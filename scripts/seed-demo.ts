// Optional: loads ONE clearly marked demo project so you can try the approval
// screens before the agents exist (Phase 2). Run: npm run seed:demo
// Everything it creates has "[DEMO]" in the name. It is not real agent work.
import postgres from "postgres";
import { businessInputSchema, createBusinessWithProject } from "../src/lib/businesses";
import { requestApproval } from "../src/lib/approvals";
import { logEvent } from "../src/lib/events";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, { max: 2, onnotice: () => {} });
  try {
    const res = await createBusinessWithProject(
      sql,
      businessInputSchema.parse({
        name: "[DEMO] Friseur Salon Beispiel",
        category: "Hair salon",
        city: "Essen",
        postalCode: "45127",
        address: "Musterstraße 1",
        rating: "4.8",
        reviewCount: "96",
        ownerNotes: "Demo data. Not a real business.",
      }),
    );
    if (!res.ok) {
      console.log("Demo project already exists. Nothing to do.");
      return;
    }
    const add = async (kind: string, content: string) => {
      const [d] = await sql`
        INSERT INTO deliverables (project_id, kind, version, content, created_by)
        VALUES (${res.projectId}, ${kind}, 1, ${content}, 'system') RETURNING id`;
      return d.id as string;
    };
    await add("pricing_note", "[DEMO] Base €250 + menu/price list (€50) + online booking (€80–150) = €380–450 net.");
    const pitch = await add(
      "pitch_text",
      "[DEMO]\nLiebes Team vom Friseur Salon Beispiel,\n\nmit 4,8 Sternen aus 96 Bewertungen sind Ihre Kundinnen und Kunden " +
        "offensichtlich begeistert. Wer heute aber online nach einem Friseur in Essen sucht, findet bei Ihnen nur den " +
        "Kartenausschnitt: keine Preise, keine Leistungen, keine Online-Terminbuchung.\n\nEine eigene Website zeigt auf " +
        "einen Blick, was Sie anbieten, macht neue Kundschaft neugierig und spart Ihnen Telefonate, weil Termine online " +
        "gebucht werden können. Im beigefügten Entwurf sehen Sie, wie Ihre Seite aussehen könnte.",
    );
    await sql`UPDATE projects SET status = 'under_review' WHERE id = ${res.projectId}`;
    await requestApproval(sql, {
      projectId: res.projectId, gate: "pitch_text", deliverableId: pitch, requestedBy: "ceo",
      summary: "[DEMO] Example of how the CEO will present a pitch text for your approval.",
    });
    await logEvent(sql, { actor: "system", type: "demo_seeded", projectId: res.projectId });
    console.log("Demo project created.");
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
