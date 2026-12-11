export function ticketSaleDateError(
  saleStartDate: Date,
  saleEndDate: Date,
  eventStartDate: Date,
  now = new Date(),
  validateSaleStartNotPast = true,
): string | null {
  if (
    !Number.isFinite(saleStartDate.getTime()) ||
    !Number.isFinite(saleEndDate.getTime()) ||
    !Number.isFinite(eventStartDate.getTime())
  ) {
    return "Enter valid ticket sale and event dates.";
  }
  if (validateSaleStartNotPast && saleStartDate.getTime() < now.getTime()) {
    return "Ticket sales cannot start in the past.";
  }
  if (saleEndDate.getTime() <= saleStartDate.getTime()) {
    return "Sale end must be after sale start.";
  }
  if (saleEndDate.getTime() >= eventStartDate.getTime()) {
    return "Ticket sale must end before the event starts.";
  }
  return null;
}
