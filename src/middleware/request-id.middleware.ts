import { randomUUID } from "crypto";
import { NextFunction, Request, Response } from "express";

export const requestId = (req: Request, res: Response, next: NextFunction) => {
  const header = req.header("x-request-id");
  const id = header && header.trim().length > 0 ? header : randomUUID();
  req.headers["x-request-id"] = id;
  res.setHeader("x-request-id", id);
  next();
};
