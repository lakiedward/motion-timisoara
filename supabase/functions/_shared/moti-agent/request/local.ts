import { stopReason, stopReply } from "../offer-guard.ts";
import type { OfferRequest } from "./offer-request.ts";
import { described } from "./text.ts";

type Local = { local: true; needsInput: true; reply: string };
const local = (reply: string): Local => ({
  local: true,
  needsInput: true,
  reply,
});

export function stopAnswer(
  request: OfferRequest,
  known: readonly string[] = [],
) {
  if ((described(request.message)?.value.length ?? 0) > 2000) {
    return local(
      "Descrierea are peste 2000 de caractere. Scurteaz-o și trimite din nou.",
    );
  }
  const stop = stopReason(request.typed, { known }) ??
    stopReason(request.message, { known });
  if (stop) return local(stopReply[stop]);
}
