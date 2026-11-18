/** The search parameter naming the page open full screen over a chat. */
export const PAGE_PARAM = "page";

/** The page open over the chat it was made in; null once that chat is gone. */
export function pageInChatPath(page: {
  id: string;
  botId: string | null;
  groupId: string | null;
}): string | null {
  const chat = page.groupId ? `/app/g/${page.groupId}` : page.botId ? `/app/${page.botId}` : null;
  return chat && `${chat}?${PAGE_PARAM}=${encodeURIComponent(page.id)}`;
}
