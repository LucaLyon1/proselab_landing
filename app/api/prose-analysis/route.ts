import Anthropic from '@anthropic-ai/sdk';
import { LoopsClient } from 'loops';
import { NextResponse, after } from 'next/server';
import {
  isValidEmail,
  parseModelJson,
  toTraitList,
} from '@/lib/model-json';

const AUTHORS = [
  { name: 'Virginia Woolf', traits: 'Stream of consciousness, interior monologue, fluid sentence structure, lyrical prose, deep psychological interiority' },
  { name: 'Ernest Hemingway', traits: 'Terse declarative sentences, iceberg theory, understated emotion, sparse dialogue, stripped-back prose' },
  { name: 'Toni Morrison', traits: 'Mythic weight, poetic rhythm, fractured chronology, oral tradition cadences, moral gravity' },
  { name: 'Raymond Carver', traits: 'Minimalism, working-class settings, unresolved tension, flat affect, precise surface detail' },
  { name: 'Joan Didion', traits: 'Cool observational clarity, precise detail, fragmented structure, emotional restraint, California noir sensibility' },
  { name: 'Gabriel García Márquez', traits: 'Magical realism, sprawling multi-generational scope, lush sensory detail, matter-of-fact surrealism, epic sentence length' },
  { name: 'Sylvia Plath', traits: 'Confessional intensity, violent metaphor, visceral body imagery, controlled rage, dark lyrical precision' },
  { name: 'James Baldwin', traits: 'Moral urgency, long flowing sentences, sermonic rhythm, emotional directness, unflinching social truth' },
  { name: 'Franz Kafka', traits: 'Absurdist bureaucratic dread, flat matter-of-fact tone describing surreal events, claustrophobic interiority, alienation' },
  { name: 'Flannery O\'Connor', traits: 'Southern gothic, grotesque characters, dark comedy, sudden violence, religious undertones, sharp dialogue' },
  { name: 'Cormac McCarthy', traits: 'Biblical cadence, no quotation marks, landscape as character, stark violence, archaic diction, long unpunctuated passages' },
  { name: 'Zadie Smith', traits: 'Multicultural polyphony, comic warmth, essayistic digressions, code-switching between registers, social observation' },
  { name: 'Haruki Murakami', traits: 'Dreamy surrealism, loneliness, mundane domestic detail alongside the uncanny, flat affectless narration, pop culture references' },
  { name: 'Chimamanda Ngozi Adichie', traits: 'Precise social observation, dual cultural perspective, restrained emotion, domestic detail as political commentary, clear direct prose' },
  { name: 'Leo Tolstoy', traits: 'Panoramic social realism, deep psychological penetration, moral seriousness, sweeping scope with intimate detail, omniscient authority' },
  { name: 'Ottessa Moshfegh', traits: 'Disaffected first-person narrators, dark humour, bodily disgust, detached clinical tone, transgressive honesty' },
  { name: 'Jorge Luis Borges', traits: 'Intellectual puzzles, labyrinthine structure, philosophical compression, erudite allusion, infinity and mirrors' },
  { name: 'Ocean Vuong', traits: 'Lyrical fragments, body and tenderness, immigrant experience, poetic compression in prose, sensory vulnerability' },
  { name: 'Denis Johnson', traits: 'Hallucinatory realism, damaged narrators, jump-cut pacing, raw spiritual yearning beneath chaos, short urgent sentences' },
  { name: 'Elena Ferrante', traits: 'Obsessive female interiority, class anxiety, volatile relationships, Naples as character, unsparing self-examination' },
];

const SYSTEM_PROMPT = `You are a literary analyst for ProseLab, a writing practice tool. You compare a user's writing sample against 20 renowned authors to identify stylistic similarities.

Here are the 20 authors and their signature traits:

${AUTHORS.map((a, i) => `${i + 1}. ${a.name} — ${a.traits}`).join('\n')}

Analyze the user's writing and return a JSON object with this exact structure:
{
  "primary": {
    "author": "Author Name",
    "traits": ["trait 1", "trait 2", "trait 3"]
  },
  "secondary": {
    "author": "Author Name",
    "traits": ["trait 1", "trait 2"]
  },
  "narrative": "A 3-4 sentence analysis written directly to the writer (use 'you/your'). Explain what specific qualities in their writing evoke the primary author. Be warm, specific, and encouraging — reference actual details from their text. End with something that makes them curious to explore this further."
}

Rules:
- primary and secondary must be different authors from the list above
- traits should be specific to what you observed in their writing, not generic
- The narrative should feel personal and insightful, not formulaic
- Keep traits to short phrases (2-5 words each)
- Return ONLY the JSON object, no markdown, no code fences`;

// Give the Anthropic call plus the Loops send room to finish, and return a
// JSON error before the platform gives up, so the page can show a message.
export const maxDuration = 60;

const MAX_TEXT_LENGTH = 20000;

type AuthorMatch = { author?: unknown; traits?: unknown };
type Analysis = {
  primary?: AuthorMatch;
  secondary?: AuthorMatch;
  narrative?: unknown;
};

export async function POST(request: Request) {
  let payload: { email?: unknown; text?: unknown; prompt?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const email =
    typeof payload.email === 'string' ? payload.email.trim() : '';
  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';

  if (!isValidEmail(email)) {
    console.error('[prose-analysis] 400: missing or invalid email');
    return NextResponse.json(
      { error: 'Please enter a valid email address' },
      { status: 400 },
    );
  }

  if (!text) {
    console.error('[prose-analysis] 400: missing text');
    return NextResponse.json({ error: 'Writing sample is required' }, { status: 400 });
  }

  if (text.length > MAX_TEXT_LENGTH) {
    console.error('[prose-analysis] 400: text too long');
    return NextResponse.json(
      { error: 'Your writing sample is too long. Please keep it under 20,000 characters.' },
      { status: 400 },
    );
  }

  const loopsApiKey = process.env.LOOPS_API_KEY;
  const transactionalId =
    process.env.LOOPS_AUTHOR_TRANSACTIONAL_ID ??
    process.env.LOOPS_TRANSACTIONAL_ID;

  if (!loopsApiKey || !transactionalId) {
    console.error('[prose-analysis] 500: missing Loops configuration');
    return NextResponse.json(
      { error: 'Email delivery is temporarily unavailable' },
      { status: 500 },
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('[prose-analysis] 500: missing ANTHROPIC_API_KEY');
    return NextResponse.json(
      { error: 'Analysis is temporarily unavailable' },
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
  // can never delay or fail the analysis email.
  after(async () => {
    try {
      await loops.updateContact({ email, properties: { userGroup: 'Prose Analysis' } });
    } catch (err) {
      console.error('[prose-analysis] Loops contact update failed for ' + email + ':', err);
    }
  });

  try {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: 'Here is the writing prompt they responded to:\n"' + prompt + '"\n\nHere is their writing:\n\n' + text,
        },
      ],
    });

    const textBlock = message.content.find((block) => block.type === 'text');
    if (!textBlock || textBlock.type !== 'text') {
      throw new Error('Unexpected response type');
    }

    const analysis = parseModelJson<Analysis>(textBlock.text);
    const primaryAuthor =
      typeof analysis.primary?.author === 'string' ? analysis.primary.author.trim() : '';
    const narrative =
      typeof analysis.narrative === 'string' ? analysis.narrative.trim() : '';

    if (!primaryAuthor || !narrative) {
      throw new Error('Analysis response was missing the primary author or narrative');
    }

    const secondaryAuthor =
      typeof analysis.secondary?.author === 'string' ? analysis.secondary.author.trim() : '';

    const demoDate = new Date().toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    await loops.sendTransactionalEmail({
      transactionalId,
      email,
      dataVariables: {
        primaryAuthor,
        secondaryAuthor,
        narrative,
        primaryTraits: toTraitList(analysis.primary?.traits).join(', '),
        secondaryTraits: toTraitList(analysis.secondary?.traits).join(', '),
        demoDate,
      },
    });

    console.log('[prose-analysis] sent to ' + email + ', matched ' + primaryAuthor);
    return NextResponse.json({ data: { ok: true } });
  } catch (err) {
    console.error('[prose-analysis] failed for ' + email + ':', err);
    return NextResponse.json(
      { error: 'We could not send your analysis. Please try again.' },
      { status: 500 },
    );
  }
}
