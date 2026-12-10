import { connectDatabase } from "../config/database";
import { User } from "../modules/auth/auth.model";
import { Event } from "../modules/events/event.model";
import { EventStatus } from "../modules/events/event.types";
import { Organization } from "../modules/organizations/organization.model";
import { Ticket } from "../tickets/ticket.model";
import { TicketStatus } from "../tickets/ticket.types";

const COUNT = 300;

const themes = [
  "Jazz",
  "Theatre",
  "Food",
  "Design",
  "Film",
  "Poetry",
  "Night Run",
  "Makers",
  "Qawwali",
  "Conference",
];

const places = [
  { city: "Hyderabad", venue: "HITEC Convention" },
  { city: "Bengaluru", venue: "Cubbon Park Lawn" },
  { city: "Chennai", venue: "Cholamandal Artists' Village" },
  { city: "Delhi", venue: "Humayun's Tomb Gardens" },
  { city: "Mumbai", venue: "Marine Drive" },
  { city: "Ahmedabad", venue: "Sabarmati Riverfront" },
];

async function seedEvents() {
  await connectDatabase();

  const organizations = await Organization.find().select("_id name status").lean();
  const activeOrganizations = organizations.filter(
    (organization) => organization.status === "active",
  );
  if (!activeOrganizations.length) {
    throw new Error("Create an organization before seeding events");
  }

  const creator = await User.findOne().sort({ createdAt: 1 }).select("_id").lean();
  if (!creator) {
    throw new Error("Create a user before seeding events");
  }

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const events = Array.from({ length: COUNT }, (_, index) => {
    const place = places[index % places.length];
    const theme = themes[index % themes.length];
    const start = new Date(now + (index % 180 + 2) * day);
    const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
    const organization = activeOrganizations[index % activeOrganizations.length];
    return {
      title: `${theme} Session ${index + 1}`,
      description: `${theme} gathering at ${place.venue}, ${place.city}.`,
      organizationId: organization._id,
      createdBy: creator._id,
      venue: place.venue,
      city: place.city,
      startDate: start,
      endDate: end,
      capacity: 80 + (index % 40) * 10,
      registeredCount: 0,
      status: EventStatus.PUBLISHED,
    };
  });

  const created = await Event.insertMany(events);
  const saleStart = new Date(now - day);
  await Ticket.insertMany(
    created.map((event, index) => ({
      eventId: event._id,
      organizationId: event.organizationId,
      name: index % 2 === 0 ? "GA" : "Reserved",
      price: 499 + (index % 12) * 100,
      quantity: 100,
      availableQuantity: 100,
      saleStartDate: saleStart,
      saleEndDate: new Date(event.startDate.getTime() - 60 * 60 * 1000),
      status: TicketStatus.ACTIVE,
    })),
  );

  console.log(`Added ${created.length} published events with one ticket each.`);
  process.exit(0);
}

seedEvents().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
