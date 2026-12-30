/**
 * Private help from the OpenPets team: one conversation per Studio account, shared with the website.
 *
 * Studio keeps only the text of a message, so what the team needs to help (topic, pet, app version)
 * travels as one line at its end. The app shows that line before sending and sets it apart afterwards.
 */

/** Studio's own limit for one message. */
const messageLimit = 2_000;
const detailsLimit = 240;
const petNameLimit = 60;
export const supportTextLimit = messageLimit - detailsLimit;

export interface SupportMessage {
  readonly id: number;
  readonly author: "user" | "team";
  readonly body: string;
  /** Seconds since 1970. */
  readonly createdAt: number;
}

export interface SupportConversation {
  /** Oldest first. */
  readonly messages: readonly SupportMessage[];
  /** Replies from the team the user has not read. */
  readonly unread: number;
}

/** The conversation, with the app and system a new message would name. */
export interface SupportSnapshot extends SupportConversation {
  readonly appLabel: string;
}

export const supportTopics = ["credits", "pet", "broken", "other"] as const;
export type SupportTopic = (typeof supportTopics)[number];

/** Written for the team, so always in English. */
const topicNames: Readonly<Record<SupportTopic, string>> = {
  credits: "Credits or payment",
  pet: "My pet came out wrong",
  broken: "Something is broken",
  other: "Something else",
};

export interface SupportDetails {
  readonly topic: SupportTopic | null;
  readonly pet: { readonly id: string; readonly name: string } | null;
  /** The app page the user came from. */
  readonly page: string | null;
  readonly appLabel: string;
}

function withoutBrackets(value: string): string {
  return value.replace(/[[\]\s]+/g, " ").trim();
}

export function describeSupportDetails({ topic, pet, page, appLabel }: SupportDetails): string {
  const parts = [
    topic && topicNames[topic],
    pet && `Pet: ${withoutBrackets(pet.name).slice(0, petNameLimit)} (${pet.id})`,
    page && `From: ${page}`,
    appLabel,
  ];
  return withoutBrackets(parts.filter(Boolean).join(" · ")).slice(0, detailsLimit - 4);
}

export function withSupportDetails(text: string, details: string | null): string {
  return details ? `${text}\n\n[${details}]` : text;
}

export function splitSupportDetails(body: string): { readonly text: string; readonly details: string | null } {
  const match = /^([\s\S]+)\n\n\[([^[\]\n]*OpenPets \d[^[\]\n]*)\]$/.exec(body);
  if (!match?.[1] || !match[2]) {
    return { text: body, details: null };
  }
  return { text: match[1], details: match[2] };
}

/** Details are worth a line when they say something new: a topic or pet, or an app the thread has not named. */
export function needsSupportDetails(details: SupportDetails, messages: readonly SupportMessage[]): boolean {
  if (details.topic || details.pet) return true;
  return !messages.some((message) => (
    message.author === "user" && splitSupportDetails(message.body).details?.includes(details.appLabel)
  ));
}

/** A message the user may send, trimmed, or null when it is empty or too long. */
export function parseSupportBody(raw: unknown): string | null {
  const body = typeof raw === "string" ? raw.trim() : "";
  return body && body.length <= messageLimit ? body : null;
}

function parseSupportMessage(raw: unknown): SupportMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, author, body, createdAt } = raw as Record<string, unknown>;
  if (typeof id !== "number" || typeof body !== "string" || typeof createdAt !== "number") return null;
  if (author !== "user" && author !== "team") return null;
  return { id, author, body, createdAt };
}

export function parseSupportConversation(raw: unknown): SupportConversation {
  const { messages, unread } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!Array.isArray(messages)) {
    throw new Error("Invalid studio support conversation.");
  }
  return {
    messages: messages.map(parseSupportMessage).filter((message) => message !== null),
    unread: typeof unread === "number" && unread > 0 ? Math.floor(unread) : 0,
  };
}
