import { Types } from "mongoose";
import { searchRegex } from "../../utils/search";

import { Event } from "./event.model";
import { CreateEventInput, EventStatus, UpdateEventInput } from "./event.types";
import { User } from "../auth/auth.model";
import { UserRole } from "../auth/auth.types";
import { Ticket } from "../../tickets/ticket.model";

export const createEvent = async (
  data: CreateEventInput,
  organizationId: string,
  createdBy: string,
  assignToCreator = false,
) => {
  if (!Types.ObjectId.isValid(organizationId)) {
    throw new Error("Invalid organization ID");
  }

  if (!Types.ObjectId.isValid(createdBy)) {
    throw new Error("Invalid user ID");
  }

  const event = await Event.create({
    ...data,
    organizationId,
    createdBy,
    status: EventStatus.DRAFT,
    registeredCount: 0,
  });

  if (assignToCreator) {
    const assignment = await User.updateOne(
      {
        _id: new Types.ObjectId(createdBy),
        role: UserRole.EVENT_MANAGER,
        organizationId: new Types.ObjectId(organizationId),
      },
      { $addToSet: { assignedEventIds: event._id } },
    );
    if (assignment.matchedCount !== 1) {
      await Event.deleteOne({ _id: event._id });
      const error = new Error("Event Manager is not associated with this organization");
      Object.assign(error, { statusCode: 403 });
      throw error;
    }
  }

  return event;
};
export interface ListEventsQuery {
  organizationId?: string;
  publishedOnly?: boolean;
  q?: string;
  city?: string;
  status?: string;
  assignedEventIds?: string[];
  page?: number;
  limit?: number;
  sort?: string;
  order?: string;
}

function parseSort(sort?: string, order?: string) {
  const raw = sort?.trim() || "startDate";
  const descending = raw.startsWith("-") || order === "desc";
  const field = raw.replace(/^-/, "");
  const allowed = new Set(["title", "startDate", "city", "price"]);
  return {
    field: allowed.has(field) ? field : "startDate",
    dir: (descending ? -1 : 1) as 1 | -1,
  };
}

export const getEvents = async (query: ListEventsQuery = {}) => {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(50, Math.max(1, query.limit ?? 9));
  const filter: Record<string, unknown> = {};

  if (query.publishedOnly) {
    filter.status = EventStatus.PUBLISHED;
  } else if (
    query.status &&
    Object.values(EventStatus).includes(query.status as EventStatus)
  ) {
    filter.status = query.status;
  }
  if (query.organizationId && Types.ObjectId.isValid(query.organizationId)) {
    filter.organizationId = new Types.ObjectId(query.organizationId);
  }
  if (query.assignedEventIds !== undefined) {
    filter._id = {
      $in: query.assignedEventIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
    };
  }
  if (query.city) {
    filter.city = searchRegex(query.city);
  }
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    filter.$or = [{ title: term }, { venue: term }, { city: term }];
  }

  const sort = parseSort(query.sort, query.order);
  const total = await Event.countDocuments(filter);
  const skip = (page - 1) * limit;

  const data =
    sort.field === "price"
      ? await Event.aggregate([
          { $match: filter },
          {
            $lookup: {
              from: "tickets",
              localField: "_id",
              foreignField: "eventId",
              as: "ticketPrices",
            },
          },
          { $addFields: { minPrice: { $min: "$ticketPrices.price" } } },
          { $project: { ticketPrices: 0 } },
          { $sort: { minPrice: sort.dir, startDate: 1 } },
          { $skip: skip },
          { $limit: limit },
        ])
      : await Event.find(filter)
          .sort({ [sort.field]: sort.dir })
          .skip(skip)
          .limit(limit)
          .lean();

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit) || 1),
    },
  };
};

export const getEventById = async (
  eventId: string,
  organizationId?: string,
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const filter: Record<string, unknown> = {
    _id: eventId,
  };

  if (organizationId) {
    filter.organizationId = organizationId;
  }

  const event = await Event.findOne(filter).lean();

  if (!event) {
    throw new Error("Event not found");
  }

  return event;
};

export const updateEvent = async (
  eventId: string,
  data: UpdateEventInput,
  organizationId: string,
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const event = await Event.findOne({ _id: eventId, organizationId });

  if (!event) {
    throw new Error("Event not found");
  }
  if (event.status === EventStatus.CANCELLED) {
    throw new Error("Cancelled events cannot be edited");
  }

  const startDate = data.startDate ?? event.startDate;
  const endDate = data.endDate ?? event.endDate;
  if (endDate.getTime() <= startDate.getTime()) {
    throw new Error("Event end date must be after start date");
  }

  if (
    data.startDate &&
    data.startDate.getTime() !== event.startDate.getTime()
  ) {
    const conflictingTicket = await Ticket.exists({
      eventId: event._id,
      saleEndDate: { $gte: startDate },
    });
    if (conflictingTicket) {
      throw new Error("Ticket sale must end before the event starts");
    }
  }

  event.set(data);
  await event.save();
  return event;
};

export const deleteEvent = async (eventId: string, organizationId: string) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const event = await Event.findOneAndDelete({
    _id: eventId,
    organizationId,
  });

  if (!event) {
    throw new Error("Event not found");
  }

  return event;
};
export const publishEvent = async (eventId: string, organizationId: string) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const event = await Event.findOneAndUpdate(
    {
      _id: eventId,
      organizationId,
      status: EventStatus.DRAFT,
    },
    {
      $set: {
        status: EventStatus.PUBLISHED,
      },
    },
    {
      new: true,
    },
  );

  if (!event) {
    throw new Error("Event not found or event cannot be published");
  }

  return event;
};

export const unpublishEvent = async (eventId: string, organizationId: string) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const event = await Event.findOneAndUpdate(
    {
      _id: eventId,
      organizationId,
      status: EventStatus.PUBLISHED,
    },
    {
      $set: {
        status: EventStatus.DRAFT,
      },
    },
    {
      new: true,
    },
  );

  if (!event) {
    throw new Error("Event not found or event cannot be unpublished");
  }

  return event;
};

const statusTransitions: Record<EventStatus, EventStatus[]> = {
  [EventStatus.DRAFT]: [EventStatus.PUBLISHED, EventStatus.CANCELLED],
  [EventStatus.PUBLISHED]: [EventStatus.DRAFT, EventStatus.CANCELLED, EventStatus.COMPLETED],
  [EventStatus.CANCELLED]: [],
  [EventStatus.COMPLETED]: [],
};

export const setEventStatus = async (
  eventId: string,
  organizationId: string,
  status: EventStatus,
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new Error("Invalid event ID");
  }

  const current = await Event.findOne({ _id: eventId, organizationId });
  if (!current) {
    throw new Error("Event not found");
  }
  if (!statusTransitions[current.status].includes(status)) {
    throw new Error(`Cannot change ${current.status} to ${status}`);
  }

  current.status = status;
  await current.save();
  return current;
};
