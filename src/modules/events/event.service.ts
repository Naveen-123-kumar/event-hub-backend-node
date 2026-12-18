import { Types } from "mongoose";
import { searchRegex } from "../../utils/search";

import { Event } from "./event.model";
import { CreateEventInput, EventStatus, UpdateEventInput } from "./event.types";
import { User } from "../auth/auth.model";
import { UserRole } from "../auth/auth.types";
import { Organization } from "../organizations/organization.model";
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
    reservedQuantity: 0,
    confirmedQuantity: 0,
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
  category?: string;
  status?: string;
  minPrice?: number;
  maxPrice?: number;
  startFrom?: string;
  startTo?: string;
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
  if (query.category?.trim()) {
    filter.category = searchRegex(query.category);
  }
  if (query.startFrom) {
    const from = new Date(query.startFrom);
    if (!Number.isNaN(from.getTime())) {
      filter.startDate = { ...(filter.startDate as object ?? {}), $gte: from };
    }
  }
  if (query.startTo) {
    const to = new Date(query.startTo);
    if (!Number.isNaN(to.getTime())) {
      filter.startDate = { ...(filter.startDate as object ?? {}), $lte: to };
    }
  }
  if (query.q?.trim()) {
    const term = searchRegex(query.q);
    const orgIds = await Organization.find({ name: term }).distinct("_id");
    filter.$or = [
      { title: term },
      { venue: term },
      { city: term },
      { category: term },
      ...(orgIds.length ? [{ organizationId: { $in: orgIds } }] : []),
    ];
  }

  const sort = parseSort(query.sort, query.order);
  const skip = (page - 1) * limit;
  const needsPricePipeline =
    sort.field === "price" ||
    query.minPrice !== undefined ||
    query.maxPrice !== undefined;

  if (needsPricePipeline) {
    const pipeline: import("mongoose").PipelineStage[] = [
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
    ];
    const priceMatch: Record<string, number> = {};
    if (query.minPrice !== undefined) priceMatch.$gte = query.minPrice;
    if (query.maxPrice !== undefined) priceMatch.$lte = query.maxPrice;
    if (Object.keys(priceMatch).length) {
      pipeline.push({ $match: { minPrice: priceMatch } });
    }
    const counted = await Event.aggregate([...pipeline, { $count: "total" }]);
    const total = counted[0]?.total ?? 0;
    const data = await Event.aggregate([
      ...pipeline,
      { $project: { ticketPrices: 0 } },
      {
        $lookup: {
          from: "organizations",
          localField: "organizationId",
          foreignField: "_id",
          as: "organization",
        },
      },
      { $addFields: { organizationName: { $arrayElemAt: ["$organization.name", 0] } } },
      { $project: { organization: 0 } },
      {
        $sort: (sort.field === "price"
          ? { minPrice: sort.dir, startDate: 1 }
          : { [sort.field]: sort.dir }) as Record<string, 1 | -1>,
      },
      { $skip: skip },
      { $limit: limit },
    ]);
    return {
      data,
      pagination: {
        page,
        limit,
        total,
        pages: Math.max(1, Math.ceil(total / limit) || 1),
      },
    };
  }

  const total = await Event.countDocuments(filter);
  const data = await Event.find(filter)
    .populate("organizationId", "name slug")
    .sort({ [sort.field]: sort.dir })
    .skip(skip)
    .limit(limit)
    .lean();

  return {
    data: data.map((event) => {
      const org = event.organizationId as unknown as { _id?: Types.ObjectId; name?: string } | Types.ObjectId;
      const organizationName =
        org && typeof org === "object" && "name" in org ? org.name : undefined;
      const organizationId =
        org && typeof org === "object" && "_id" in org
          ? String(org._id)
          : String(event.organizationId);
      return { ...event, organizationId, organizationName };
    }),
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

  const event = await Event.findOne(filter)
    .populate("organizationId", "name slug email")
    .lean();

  if (!event) {
    throw new Error("Event not found");
  }

  const org = event.organizationId as unknown as
    | { _id?: Types.ObjectId; name?: string; slug?: string; email?: string }
    | Types.ObjectId;
  const organizationName =
    org && typeof org === "object" && "name" in org ? org.name : undefined;
  const resolvedOrganizationId =
    org && typeof org === "object" && "_id" in org
      ? String(org._id)
      : String(event.organizationId);

  return {
    ...event,
    organizationId: resolvedOrganizationId,
    organizationName,
    organization:
      org && typeof org === "object" && "name" in org
        ? {
            _id: resolvedOrganizationId,
            name: org.name,
            slug: org.slug,
            email: org.email,
          }
        : undefined,
  };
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
