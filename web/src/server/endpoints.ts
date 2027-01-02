import type { Endpoint, PayloadRequest } from "payload";
import * as actions from "./actions.ts";
import { exportEndpoints } from "./exports.ts";
import { Refused } from "./input.ts";
import { websiteEndpoint } from "./website.ts";

type Action = (ctx: actions.Ctx, input: unknown) => Promise<unknown>;

/** POST /api/gym/<path> with a JSON body. The signed-in user and their gym come from the session. */
function post(path: string, action: Action): Endpoint {
  return {
    path: `/gym/${path}`,
    method: "post",
    handler: async (req: PayloadRequest) => {
      try {
        const ctx = actions.contextOf(req);
        const body: unknown = await req.json?.().catch(() => null);
        return Response.json(await action(ctx, body));
      } catch (error) {
        if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
        throw error;
      }
    },
  };
}

export const endpoints: Endpoint[] = [
  post("join", actions.join),
  post("renew", actions.renew),
  post("payment", actions.takePayment),
  post("refund", actions.refund),
  post("pause", actions.pause),
  post("resume", actions.resume),
  post("check-in", actions.checkIn),
  post("contact", actions.logContact),
  post("outcome", actions.recordOutcome),
  ...exportEndpoints,
  websiteEndpoint,
];
