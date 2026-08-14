import { getPiThreadSupervisor } from "@assistant-ui/react-pi/node";

type ReloadableSession = {
  reload(): Promise<void>;
};

type SupervisorRecord = {
  session: ReloadableSession;
};

const isReloadableSession = (value: unknown): value is ReloadableSession =>
  typeof value === "object" &&
  value !== null &&
  "reload" in value &&
  typeof value.reload === "function";

/**
 * Reload every live Pi AgentSession owned by the pinned react-pi supervisor.
 * react-pi 0.0.16 does not yet expose this operation publicly, while Pi's
 * official AgentSession.reload() is the required package lifecycle boundary.
 */
export const reloadLivePiSessions = async () => {
  const records = Reflect.get(getPiThreadSupervisor(), "records") as unknown;
  if (!(records instanceof Map)) {
    throw new Error("The Pi runtime does not expose its live session registry.");
  }
  const sessions: ReloadableSession[] = [];
  for (const value of records.values()) {
    const record = value as Partial<SupervisorRecord>;
    if (!isReloadableSession(record.session)) {
      throw new Error("The Pi runtime returned an invalid live session.");
    }
    sessions.push(record.session);
  }
  await Promise.all(sessions.map((session) => session.reload()));
};
