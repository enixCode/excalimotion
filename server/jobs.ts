// Un travail que seul un navigateur sait faire : mesurer un texte, dessiner une image.
// Tous les onglets ouverts sur la scène le reçoivent, car un onglet caché peut être gelé : la première réponse gagne.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Edit } from "./mcp.ts";
import type { Tab } from "./scenes.ts";

export type Job = { type: "edit"; edit: Edit } | { type: "image"; frame?: string; step?: number };
export const Answer = z.union([z.object({ error: z.string() }), z.object({ ok: z.unknown() })]);
type Answer = z.infer<typeof Answer>;

const waiting = new Map<string, (answer: Answer) => void>();

export async function ask(tabs: Iterable<Tab>, job: Job) {
  const id = randomUUID();
  const { promise, resolve } = Promise.withResolvers<Answer>();
  waiting.set(id, resolve);
  const timer = setTimeout(resolve, 15_000, { error: "The open tab did not answer within 15 seconds. Ask the user to reload it." });
  for (const tab of tabs) tab("job", { id, ...job });
  const answer = await promise;
  clearTimeout(timer);
  waiting.delete(id);
  if ("error" in answer) throw new Error(answer.error);
  return answer.ok;
}

export const answerJob = (id: string, answer: Answer) => waiting.get(id)?.(answer);
