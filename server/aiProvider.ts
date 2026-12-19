import { GoogleGenAI } from '@google/genai';

export interface CandidateResearchOutput {
  company: {
    legal_name: string;
    common_name: string;
    corporate_group_name: string | null;
    ownership_type: 'SOE' | 'Private Domestic' | 'Multinational' | 'Joint Venture' | 'Publicly Listed' | 'Other';
    headquarters_province: string | null;
    overview_summary: string;
    market_category_code: 'MKT-01' | 'MKT-02' | 'MKT-03' | 'MKT-04' | 'MKT-05' | 'MKT-06';
  };
  facility: {
    name: string;
    province: string;
    capacity_summary: string | null;
    operating_status: 'Active' | 'Under Construction' | 'Planned' | 'Care & Maintenance' | 'Decommissioned' | 'Unknown';
    overview_summary: string;
  };
  capex_or_opex_signal: {
    kind: 'CAPEX' | 'OPEX';
    title: string;
    technical_scope: string;
  };
  source_citation: {
    publisher: string;
    title: string;
    source_url: string;
    document_location: string;
    excerpt_text: string;
  };
  agent_notes: string;
}

export async function runResearchOrchestratorWithGemini(
  targetQuery: string,
  jobType: string
): Promise<CandidateResearchOutput> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = `You are the Research Orchestrator for Indonesia Market Intelligence | PT. Inovasi Teknik Asia.
Generate a structured, conservative CANDIDATE research brief for an Indonesian industrial topic.
STRICT GOVERNANCE RULES:
1. Do not invent unverified financial figures or false precision; if exact capacity is unknown, state "Unverified - requires primary confirmation" or null.
2. Map the company to exactly one primary category code from MKT-01..MKT-06.
3. Never treat this output as Verified; it enters strictly as a To Verify candidate for human review.
4. Provide realistic Indonesian industrial source metadata and excerpt context for verification follow-up.
5. Do not create OEM/Principal mapping modules; focus on company, facility, process, CAPEX/OPEX technical needs.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: systemInstruction,
    input: `Job Type: ${jobType}\nResearch Target: ${targetQuery}\nProduce one structured Indonesian industrial intelligence candidate record.`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          company: {
            type: 'object',
            properties: {
              legal_name: { type: 'string' },
              common_name: { type: 'string' },
              corporate_group_name: { type: 'string' },
              ownership_type: {
                type: 'string',
                enum: ['SOE', 'Private Domestic', 'Multinational', 'Joint Venture', 'Publicly Listed', 'Other'],
              },
              headquarters_province: { type: 'string' },
              overview_summary: { type: 'string' },
              market_category_code: {
                type: 'string',
                enum: ['MKT-01', 'MKT-02', 'MKT-03', 'MKT-04', 'MKT-05', 'MKT-06'],
              },
            },
            required: ['legal_name', 'common_name', 'ownership_type', 'overview_summary', 'market_category_code'],
          },
          facility: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              province: { type: 'string' },
              capacity_summary: { type: 'string' },
              operating_status: {
                type: 'string',
                enum: ['Active', 'Under Construction', 'Planned', 'Care & Maintenance', 'Decommissioned', 'Unknown'],
              },
              overview_summary: { type: 'string' },
            },
            required: ['name', 'province', 'operating_status', 'overview_summary'],
          },
          capex_or_opex_signal: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['CAPEX', 'OPEX'] },
              title: { type: 'string' },
              technical_scope: { type: 'string' },
            },
            required: ['kind', 'title', 'technical_scope'],
          },
          source_citation: {
            type: 'object',
            properties: {
              publisher: { type: 'string' },
              title: { type: 'string' },
              source_url: { type: 'string' },
              document_location: { type: 'string' },
              excerpt_text: { type: 'string' },
            },
            required: ['publisher', 'title', 'source_url', 'document_location', 'excerpt_text'],
          },
          agent_notes: { type: 'string' },
        },
        required: ['company', 'facility', 'capex_or_opex_signal', 'source_citation', 'agent_notes'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) {
    throw new Error('AI orchestrator returned an empty structured response.');
  }
  return JSON.parse(raw) as CandidateResearchOutput;
}
