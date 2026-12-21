import Anthropic from "@anthropic-ai/sdk";
import { LoopsClient } from "loops";
import { NextResponse, after } from "next/server";
import { isValidEmail, parseModelJson } from "@/lib/model-json";

const ORIGINAL_PASSAGE =
  '"She had a perpetual sense, as she watched the taxi cabs, of being out, out, far out to sea and alone." — Virginia Woolf, Mrs Dalloway';

const CONSTRAINT_PROMPT =
  "Rewrite this passage so that the character's loneliness is conveyed entirely through concrete, physical detail — what the body does, what the senses register, what the world looks like. Remove every abstraction: no 'sense,' no 'feeling,' no naming of emotions. Let the reader feel the isolation only through tangible things.";

const CATEGORIES = [
  {
    key: "STRUCTURE",
    color: "#E8D78A",
    description:
      "Sentence shape, rhythm, syntactic variation, repetition. How is the prose architected on the page? Is there a discernible cadence — short/long, fragment vs. flowing?",
  },
  {
    key: "VOICE",
    color: "#A9C7E0",
    description:
      "The personality bleeding through word choice and sensibility. Is the diction precise, lyrical, restrained, ornate? Does it feel like a particular consciousness is observing?",
  },
  {
    key: "IMAGERY",
    color: "#B8D6B0",
    description:
      "Concrete sensory anchors. The constraint is to convey loneliness through the physical world — score how well the writer chose specific, tangible images instead of abstractions.",
  },
  {
    key: "PACING",
    color: "#E5B09A",
    description:
      "How time and emotional weight are distributed. Pauses, white space, where the sentence stops. Does silence land where it should?",
  },
];

const SYSTEM_PROMPT = `You are a craft analyst for ProseLab, a writing practice tool. The writer has rewritten the following passage from Virginia Woolf's *Mrs Dalloway*:

${ORIGINAL_PASSAGE}

The constraint they were given was:
"${CONSTRAINT_PROMPT}"

Your job is to grade their rewrite across four craft categories and write a short, warm, specific reflection.

The four categories are:
${CATEGORIES.map((c, i) => `${i + 1}. ${c.key} — ${c.description}`).join("\n")}

Return a JSON object with this exact structure:
{
  "scores": [
    { "category": "STRUCTURE", "score": 78, "note": "One short sentence (≤14 words) referencing something specific in their rewrite." },
    { "category": "VOICE",     "score": 62, "note": "..." },
    { "category": "IMAGERY",   "score": 91, "note": "..." },
    { "category": "PACING",    "score": 84, "note": "..." }
  ],
  "narrative": "A 3-4 sentence reflection written directly to the writer (use 'you/your'). Reference specific phrases or images from their text. Be warm, precise, and land on something that opens up the next thing they could try.",
  "headline": "A 4-8 word headline that names the dominant quality of their rewrite — e.g. 'Tender, observed, almost still.' or 'A camera that refuses to look away.'"
}

Rules:
- The score for IMAGERY should weigh whether they actually obeyed the constraint (no abstractions like 'feel', 'sense', 'lonely').
- Notes must reference the writer's actual text — do not write generic praise.
- Return ONLY the raw JSON object. Do not include markdown code blocks, backticks, commentary, or any preamble.`;

// Give the Anthropic call plus the Loops send room to finish, and return a
// JSON error before the platform gives up, so the page can show a message.
export const maxDuration = 60;

const MAX_TEXT_LENGTH = 20000;

type Score = { category?: unknown; score?: unknown; note?: unknown };
type Analysis = { scores?: unknown; narrative?: unknown; headline?: unknown };

export async function POST(request: Request) {
  let payload: { email?: unknown; text?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  const text = typeof payload.text === "string" ? payload.text.trim() : "";

  if (!isValidEmail(email)) {
    console.error("[demo] 400: missing or invalid email");
    return NextResponse.json(
      { error: "Please enter a valid email address" },
      { status: 400 },
    );
  }

  if (!text) {
    console.error("[demo] 400: missing text");
    return NextResponse.json({ error: "Rewrite is required" }, { status: 400 });
  }

  if (text.length > MAX_TEXT_LENGTH) {
    console.error("[demo] 400: text too long");
    return NextResponse.json(
      { error: "Your rewrite is too long. Please keep it under 20,000 characters." },
      { status: 400 },
    );
  }

  const loopsApiKey = process.env.LOOPS_API_KEY;
  const transactionalId = process.env.LOOPS_DEMO_TRANSACTIONAL_ID;

  if (!loopsApiKey || !transactionalId) {
    console.error("[demo] 500: missing Loops configuration");
    return NextResponse.json(
      { error: "Email delivery is temporarily unavailable" },
      { status: 500 },
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("[demo] 500: missing ANTHROPIC_API_KEY");
    return NextResponse.json(
      { error: "Scoring is temporarily unavailable" },
      { status: 500 },
    );
  }

  // Bound the Anthropic call so a slow response becomes a clear JSON error
  // rather than a platform timeout. Timeouts are not retried.
  const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    timeout: 40000,
    maxRetries: 1,
  });
  const loops = new LoopsClient(loopsApiKey);

  // Saving the contact is best-effort: it runs after the response is sent and
  // can never delay or fail the scorecard email.
  after(async () => {
    try {
      await loops.updateContact({
        email,
        properties: { userGroup: "Extract Demo" },
      });
    } catch (err) {
      console.error("[demo] Loops contact update failed for " + email + ":", err);
    }
  });

  try {
    const message = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content:
            "Here is the writer's rewrite of the Woolf passage:\n\n" + text,
        },
      ],
    });

    const textBlock = message.content.find((block) => block.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      throw new Error("Unexpected response type");
    }

    const analysis = parseModelJson<Analysis>(textBlock.text);
    const scores = (Array.isArray(analysis.scores) ? analysis.scores : [])
      .map((s) => s as Score)
      .filter(
        (s) =>
          typeof s.category === "string" &&
          Number.isFinite(Number(s.score)),
      )
      .map((s) => ({
        category: String(s.category),
        score: Number(s.score),
        note: typeof s.note === "string" ? s.note : "",
      }));
    const narrative =
      typeof analysis.narrative === "string" ? analysis.narrative.trim() : "";
    const headline =
      typeof analysis.headline === "string" ? analysis.headline.trim() : "";

    if (scores.length === 0 || !narrative) {
      throw new Error("Scorecard response was missing scores or narrative");
    }

    const scoreSummary = scores
      .map((s) => s.category + ": " + Math.round(s.score))
      .join(" · ");

    const demoDate = new Date().toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const highlights = scores
      .map((s) => {
        const category =
          s.category.charAt(0) + s.category.slice(1).toLowerCase();
        return "<li><strong>" + category + " — " + Math.round(s.score) + ".</strong> " + s.note + "</li>";
      })
      .join("");

    await loops.sendTransactionalEmail({
      transactionalId,
      email,
      dataVariables: {
        summary: (headline + " " + narrative).trim(),
        demoDate,
        highlights: "<ul>" + highlights + "</ul>",
      },
    });

    console.log("[demo] summary sent to " + email + ", " + scoreSummary);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    console.error("[demo] failed for " + email + ":", err);
    return NextResponse.json(
      { error: "We could not send your scorecard. Please try again." },
      { status: 500 },
    );
  }
}
