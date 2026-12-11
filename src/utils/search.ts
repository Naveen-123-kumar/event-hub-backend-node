export function escapeSearchTerm(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function searchRegex(value: string) {
  return new RegExp(escapeSearchTerm(value.trim()), "i");
}
