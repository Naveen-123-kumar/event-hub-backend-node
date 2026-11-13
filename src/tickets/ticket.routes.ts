import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { optionalAuthenticate } from "../middleware/optional-auth.middleware";
import { authorize } from "../middleware/authorization.middleware";
import { Permission } from "../modules/auth/auth.types";

import {
  createTicketController,
  deleteTicketController,
  getEventTicketsController,
  getTicketController,
  updateTicketController,
} from "./ticket.controller";

const router = Router();

router.post(
  "/events/:eventId",
  authenticate,
  authorize(Permission.TICKET_CREATE),
  createTicketController,
);
router.get("/events/:eventId", optionalAuthenticate, getEventTicketsController);
router.get("/:ticketId", optionalAuthenticate, getTicketController);
router.patch(
  "/:ticketId",
  authenticate,
  authorize(Permission.TICKET_UPDATE),
  updateTicketController,
);
router.delete(
  "/:ticketId",
  authenticate,
  authorize(Permission.TICKET_DELETE),
  deleteTicketController,
);

export default router;
