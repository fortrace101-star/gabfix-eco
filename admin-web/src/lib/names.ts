const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * Replace any raw id in a server message with the person's name, so a failed
 * assignment never shows a UUID in a toast.
 */
export const withNames = (message: string, nameById: Map<string, string>): string =>
  message.replace(UUID, (id) => nameById.get(id.toLowerCase()) ?? 'that technician');
