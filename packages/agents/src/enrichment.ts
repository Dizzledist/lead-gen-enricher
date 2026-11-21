import { z } from 'zod';
import { ResearchClaim, WebsiteResult, ProviderId } from '@businessos/core';
import { executeTool, type AgentDefinition } from './index';
export async function researchWithHarness<T>(
  id:
    | 'research.website'
    | 'research.verify'
    | 'research.evaluate'
    | 'research.search'
    | 'research.identity'
    | 'research.directory',
  input: unknown,
  output: z.ZodType<T>,
  execute: (input: unknown) => Promise<T>,
  authorization: { agent: AgentDefinition; tools: string[] },
  workspaceId: string,
  signal: AbortSignal,
) {
  return executeTool(
    {
      id,
      input: z
        .object({
          locationId: z.string().min(1).max(150),
          website: z.string().url().optional(),
          query: z.string().min(1).max(1500).optional(),
          email: z.string().max(254).optional(),
          provider: ProviderId.optional(),
        })
        .strict(),
      output,
      requiresApproval: false,
      execute,
    },
    input,
    {
      workspaceId,
      workflowId: 'contact-enrichment-v1',
      agentId: authorization.agent.id,
      signal,
      allowedTools: authorization.tools,
    },
    [authorization.agent],
  );
}
export const WebsiteOutput = WebsiteResult;
export const ClaimOutput = z.array(ResearchClaim).max(2000);
