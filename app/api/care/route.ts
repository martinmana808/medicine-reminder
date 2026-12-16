import { listCaregivers, listPatients } from "@/lib/care";
import { apiUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Who looks after me, and who I look after. */
export async function GET(req: Request) {
  const userId = await apiUserId(req);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const [caregivers, patients] = await Promise.all([listCaregivers(userId), listPatients(userId)]);
  return Response.json({ caregivers, patients });
}
