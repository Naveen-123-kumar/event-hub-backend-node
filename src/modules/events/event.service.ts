import { Types } from "mongoose";

import { Event } from "./event.model";
import { CreateEventInput, EventStatus, UpdateEventInput } from "./event.types";

export const createEvent = async (
  data: CreateEventInput,
  organizationId: string,
  createdBy: string,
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

  return event;
};
export interface ListEventsQuery {
  organizationId?: string;
  publishedOnly?: boolean;
  q?: string;
  city?: string;
  page?: number;
  limit?: number;
  sort?: string;
}

export const getEvents = async (query: ListEventsQuery = {}) => {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(50, Math.max(1, query.limit ?? 9));
  const filter: Record<string, unknown> = {};

  if (query.publishedOnly) {
    filter.status = EventStatus.PUBLISHED;
  }
  if (query.organizationId) {
    filter.organizationId = query.organizationId;
  }
  if (query.city) {
    filter.city = new RegExp(query.city, "i");
  }
  if (query.q?.trim()) {
    const term = new RegExp(query.q.trim(), "i");
    filter.$or = [{ title: term }, { venue: term }, { city: term }];
  }

  const sort: Record<string, 1 | -1> =
    query.sort === "title" ? { title: 1 } : { startDate: 1 };

  const [data, total] = await Promise.all([
    Event.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Event.countDocuments(filter),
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

  const event = await Event.findOneAndUpdate(
    {
      _id: eventId,
      organizationId,
    },
    {
      $set: data,
    },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!event) {
    throw new Error("Event not found");
  }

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
