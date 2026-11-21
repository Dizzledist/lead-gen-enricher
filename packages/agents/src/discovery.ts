import { z } from 'zod';
import { executeTool, type AgentDefinition, type Tool } from './index';
import {
  type DiscoveryContext,
  type DiscoveryPage,
  type PagedDiscoveryAdapter,
} from '@businessos/providers';
const record = z.object({
  externalId: z.string().min(1),
  name: z.string().min(1),
  address: z.string(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  category: z.string(),
  website: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  sourceUrl: z.string().url(),
  isExample: z.boolean(),
  sourceId: z.enum(['mock', 'osm', 'overture', 'smokeshops']),
  origin: z.enum(['real', 'mock', 'imported', 'manual']),
  retrievedAt: z.string(),
  license: z.string(),
  raw: z.record(z.string(), z.unknown()),
  socials: z.array(z.string()),
  operatingStatus: z.string().nullable(),
  evidence: z.record(z.string(), z.unknown()),
  categories: z.array(z.string()),
  release: z.string().optional(),
});
const output = z.object({
  records: z.array(record).max(500),
  cursor: z.string().nullable(),
  done: z.boolean(),
  requests: z.number().int().nonnegative(),
  scanned: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
  warnings: z.array(z.string()),
});
export async function discoverPageWithHarness(
  adapter: PagedDiscoveryAdapter,
  input: DiscoveryContext,
  workspaceId: string,
  authorization: { agent: AgentDefinition; tools: string[] },
) {
  const tool: Tool<DiscoveryContext, DiscoveryPage> = {
    id: 'discovery.' + adapter.id,
    input: z.custom<DiscoveryContext>(
      (v) => !!v && typeof v === 'object' && 'config' in v && 'partition' in v,
    ),
    output,
    requiresApproval: false,
    execute: (context) => adapter.discoverPage(context),
  };
  return executeTool(
    tool,
    input,
    {
      workspaceId,
      workflowId: 'lead-discovery-v1',
      agentId: authorization.agent.id,
      signal: input.signal,
      allowedTools: authorization.tools,
    },
    [authorization.agent],
  );
}
