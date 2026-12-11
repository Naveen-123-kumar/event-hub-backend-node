import { z } from "zod";

export const utcDateTimeSchema = z
  .iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));
