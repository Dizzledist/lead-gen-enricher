import { z } from 'zod';
import { AppError, SearchSchema, type SearchConfig } from '@businessos/core';
import { getDiscoveryAdapter } from '@businessos/providers';
export type AgentDefinition = {
  id: string;
  name: string;
  parentId: string | null;
  workspaceId: string | null;
  role: string;
  tools: string[];
  responsibilities: string;
};
export const agents: AgentDefinition[] = [
  {
    id: 'master',
    name: 'Master Orchestrator',
    parentId: null,
    workspaceId: null,
    role: 'platform',
    tools: ['workflow.delegate'],
    responsibilities:
      'Select registered workflows, delegate within scope, monitor outcomes; no data-access bypass.',
  },
  {
    id: 'dizzle-business',
    name: 'Dizzle Business Agent',
    parentId: 'master',
    workspaceId: 'dizzle',
    role: 'business',
    tools: ['workflow.delegate'],
    responsibilities: 'Coordinate approved Dizzle workflows.',
  },
  {
    id: 'dizzle-discovery',
    name: 'Lead Discovery Agent',
    parentId: 'dizzle-business',
    workspaceId: 'dizzle',
    role: 'department',
    tools: ['discovery.mock', 'discovery.osm', 'discovery.overture'],
    responsibilities: 'Discover businesses through approved adapters.',
  },
  {
    id: 'dizzle-enrichment',
    name: 'Contact Enrichment Agent',
    parentId: 'dizzle-business',
    workspaceId: 'dizzle',
    role: 'department',
    tools: ['research.evaluate'],
    responsibilities:
      'Enrichment Orchestrator: coordinate bounded website, verification and evidence tools. No unrestricted tools.',
  },
  ...[
    [
      'website',
      'Website Research Agent',
      ['research.website'],
      'Research permitted public business pages.',
    ],
    [
      'search',
      'Search Research Agent',
      ['research.search'],
      'Optional search API adapter; disabled without reviewed configuration.',
    ],
    [
      'identity',
      'Business Identity Research Agent',
      ['research.identity', 'research.directory'],
      'State-aware identity interfaces; registered agents are not owners.',
    ],
    [
      'owner',
      'Owner/Buyer Research Agent',
      ['research.evaluate'],
      'Evaluate explicit named-role evidence; never guess owners.',
    ],
    [
      'verification',
      'Contact Verification Agent',
      ['research.verify'],
      'Syntax, MX and numbering-plan checks; no deliverability or identity inference.',
    ],
    [
      'evidence',
      'Evidence and Confidence Evaluator',
      ['research.evaluate'],
      'Keep identity, association and deliverability separate.',
    ],
  ].map(([key, name, tools, responsibilities]) => ({
    id: 'dizzle-' + key,
    name: name as string,
    parentId: 'dizzle-enrichment',
    workspaceId: 'dizzle',
    role: 'specialist',
    tools: tools as string[],
    responsibilities: responsibilities as string,
  })),
  {
    id: 'cheddr-business',
    name: 'Cheddr Business Agent',
    parentId: 'master',
    workspaceId: 'cheddr',
    role: 'business',
    tools: [],
    responsibilities: 'Reserved; operational modules not implemented.',
  },
  {
    id: 'hitt-business',
    name: 'HITT Business Agent',
    parentId: 'master',
    workspaceId: 'hitt',
    role: 'business',
    tools: [],
    responsibilities: 'Reserved; operational modules not implemented.',
  },
];
export type ToolContext = {
  workspaceId: string;
  workflowId: string;
  agentId: string;
  signal: AbortSignal;
  allowedTools: readonly string[];
  approvalId?: string;
};
export interface Tool<I, O> {
  id: string;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  requiresApproval: boolean;
  execute: (input: I, context: ToolContext) => Promise<O>;
}
export async function executeTool<I, O>(
  tool: Tool<I, O>,
  input: unknown,
  context: ToolContext,
  registry: readonly AgentDefinition[] = agents,
): Promise<O> {
  const agent = registry.find((a) => a.id === context.agentId);
  if (
    !agent ||
    agent.workspaceId !== context.workspaceId ||
    !agent.tools.includes(tool.id) ||
    !context.allowedTools.includes(tool.id) ||
    !(
      (context.workflowId === 'lead-discovery-v1' && tool.id.startsWith('discovery.')) ||
      (context.workflowId === 'contact-enrichment-v1' && tool.id.startsWith('research.'))
    )
  )
    throw new AppError(
      'TOOL_FORBIDDEN',
      'Agent, workspace, and workflow must all authorize this tool.',
      403,
    );
  // An arbitrary approval ID is never treated as approval; approval-required tools stay disabled.
  if (tool.requiresApproval)
    throw new AppError(
      'APPROVAL_REQUIRED',
      'Approval-required tool execution is disabled in Phase 1.',
      403,
    );
  context.signal.throwIfAborted();
  return tool.output.parse(await tool.execute(tool.input.parse(input), context));
}
export async function discoverWithHarness(
  config: SearchConfig,
  workspaceId: string,
  signal: AbortSignal,
  authorization: { agent: AgentDefinition; tools: readonly string[] },
) {
  const output = z.array(
    z.object({
      externalId: z.string(),
      name: z.string(),
      address: z.string(),
      city: z.string(),
      state: z.string(),
      zip: z.string(),
      category: z.string(),
      website: z.string().nullable(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      latitude: z.number(),
      longitude: z.number(),
      sourceUrl: z.string().url(),
      isExample: z.boolean(),
    }),
  );
  const tool: Tool<SearchConfig, z.infer<typeof output>> = {
    id: 'discovery.mock',
    input: SearchSchema,
    output,
    requiresApproval: false,
    execute: (input, context) => getDiscoveryAdapter('mock').discover(input, context.signal),
  };
  return executeTool(
    tool,
    config,
    {
      workspaceId,
      workflowId: 'lead-discovery-v1',
      agentId: authorization.agent.id,
      signal,
      allowedTools: authorization.tools,
    },
    [authorization.agent],
  );
}
export interface ModelRequest {
  system: string;
  input: unknown;
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
}
export interface ModelResponse {
  output: unknown;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  model: string;
  provider: string;
}
export interface ModelAdapter {
  id: 'openai' | 'anthropic' | 'mock';
  generate(request: ModelRequest, signal: AbortSignal): Promise<ModelResponse>;
}
export class MockModelAdapter implements ModelAdapter {
  id = 'mock' as const;
  async generate(_request: ModelRequest, signal: AbortSignal): Promise<ModelResponse> {
    signal.throwIfAborted();
    return {
      output: { simulated: true },
      inputTokens: 0,
      outputTokens: 0,
      costMicros: 0,
      model: 'deterministic-fixture',
      provider: 'mock',
    };
  }
}
// Provider-specific transport contracts keep model selection outside workflow code.
// Network implementations are intentionally blocked until explicit provider configuration.
export class ConfigurableModelAdapter implements ModelAdapter {
  constructor(
    public id: 'openai' | 'anthropic',
    public model: string,
    private transport?: (request: ModelRequest, signal: AbortSignal) => Promise<ModelResponse>,
  ) {}
  async generate(request: ModelRequest, signal: AbortSignal) {
    if (!this.transport)
      throw new AppError(
        'MODEL_NOT_CONFIGURED',
        `${this.id} transport is disabled. No paid API calls are enabled.`,
        422,
      );
    return this.transport(request, signal);
  }
}
export const outreachPlan = [
  { touch: 1, channel: 'email', offsetDays: 0, requiresApproval: true },
  { touch: 2, channel: 'live_call', offsetDays: 3, requiresApproval: true },
  { touch: 3, channel: 'postcard', offsetDays: 8, requiresApproval: true },
  { touch: 4, channel: 'email', after: 'postcard_mailing_window', requiresApproval: true },
  { touch: 5, channel: 'live_call', after: '4_to_5_business_days', requiresApproval: true },
];
export function outreachEligibility(): { eligible: false; reasons: string[] } {
  return {
    eligible: false,
    reasons: [
      'Live outreach disabled in Phase 1',
      'Product jurisdiction, provider policy, suppression, customer, consent, budget, time zone, and approval checks require implementation',
    ],
  };
}
