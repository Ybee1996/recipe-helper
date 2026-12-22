export const OFFLINE_MESSAGE = "You’re offline. Connect to the internet and try again.";

/** fetch() for changes that need a connection, with a readable error. */
export async function onlineFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    // Browsers word this differently ("Failed to fetch", "Load failed").
    if (error instanceof TypeError) throw new Error(OFFLINE_MESSAGE);
    throw error;
  }
}
