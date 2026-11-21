import { agents } from '@businessos/agents';
import { sourceCatalog } from '@businessos/providers';
import { sql, type Database, scoped } from './index';
export async function seed(db: Database) {
  await db.orm.execute(
    sql`INSERT INTO organizations(id,name) VALUES('businessos','BusinessOS Group') ON CONFLICT DO NOTHING`,
  );
  await db.orm.execute(
    sql`INSERT INTO users(id,email,display_name) VALUES('local-admin','admin@businessos.example','Alex') ON CONFLICT DO NOTHING`,
  );
  await db.orm.execute(
    sql`INSERT INTO roles(id,name,permissions) VALUES('admin','Workspace administrator','["read","write","jobs:manage","export","sources:manage","duplicates:review","enrichment:manage","contacts:review"]'::jsonb) ON CONFLICT DO NOTHING`,
  );
  for (const [id, name, industry, modules] of [
    [
      'dizzle',
      'Dizzle Distribution',
      'Wholesale distribution',
      ['overview', 'lead-engine', 'leads', 'agents', 'workflows', 'activity'],
    ],
    ['cheddr', 'Cheddr', 'Retail e-commerce', []],
    ['hitt', 'HITT', 'Retail e-commerce', []],
  ] as const) {
    await db.orm.execute(
      sql`INSERT INTO workspaces(id,organization_id,slug,name,industry,enabled_modules) VALUES(${id},'businessos',${id},${name},${industry},${JSON.stringify(modules)}::jsonb) ON CONFLICT DO NOTHING`,
    );
    await db.orm.execute(
      sql`INSERT INTO memberships(user_id,workspace_id,role_id) VALUES('local-admin',${id},'admin') ON CONFLICT DO NOTHING`,
    );
    if (id === 'dizzle')
      await scoped(db, id, async (tx) => {
        await tx.execute(
          sql`INSERT INTO workflows(id,workspace_id,name,definition) VALUES('dizzle-discovery-v1','dizzle','Lead discovery v1','{"key":"lead-discovery-v1","steps":6,"provider":"mock"}'::jsonb) ON CONFLICT DO NOTHING`,
        );
      });
  }
  for (const source of sourceCatalog)
    await db.orm.execute(
      sql`INSERT INTO data_sources(id,name,kind,status,license,config) VALUES(${source.id},${source.name},'discovery',${source.status},${source.attribution},${JSON.stringify(source)}::jsonb) ON CONFLICT(id) DO UPDATE SET status=excluded.status,config=excluded.config`,
    );
  for (const agent of agents) {
    await db.orm.execute(
      sql`INSERT INTO agent_definitions(id,name,parent_id,role,definition) VALUES(${agent.id},${agent.name},${agent.parentId},${agent.role},${JSON.stringify(agent)}::jsonb) ON CONFLICT DO NOTHING`,
    );
    if (agent.workspaceId)
      await scoped(db, agent.workspaceId, async (tx) => {
        await tx.execute(
          sql`INSERT INTO agents(id,workspace_id,definition_id,enabled,config) VALUES(${agent.id},${agent.workspaceId},${agent.id},${agent.id === 'dizzle-discovery' || agent.id === 'dizzle-business'},'{}'::jsonb) ON CONFLICT DO NOTHING`,
        );
      });
  }
  await db.orm.execute(
    sql`INSERT INTO agent_tools(id,tool_key,input_schema,output_schema,requires_approval) VALUES('discovery.mock','discovery.mock','{"$ref":"SearchSchema"}'::jsonb,'{"type":"array"}'::jsonb,false) ON CONFLICT DO NOTHING`,
  );
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`INSERT INTO tool_grants(id,workspace_id,agent_id,tool_id,workflow_key) VALUES('dizzle-discovery-mock','dizzle','dizzle-discovery','discovery.mock','lead-discovery-v1') ON CONFLICT DO NOTHING`,
    );
    for (const source of sourceCatalog)
      await tx.execute(
        sql`INSERT INTO workspace_sources(workspace_id,source_id,enabled) VALUES('dizzle',${source.id},${source.id === 'mock' || source.id === 'osm' || source.id === 'overture'}) ON CONFLICT DO NOTHING`,
      );
  });
  // Definitions gain public tools, but an instance still requires explicit per-workflow grants.
  await db.orm.execute(
    sql`UPDATE agent_definitions SET definition=jsonb_set(definition,'{tools}','["discovery.mock","discovery.osm","discovery.overture"]'::jsonb) WHERE id='dizzle-discovery'`,
  );
  for (const source of ['osm', 'overture']) {
    const tool = 'discovery.' + source;
    await db.orm.execute(
      sql`INSERT INTO agent_tools(id,tool_key,input_schema,output_schema,requires_approval) VALUES(${tool},${tool},'{"$ref":"DiscoveryContext"}'::jsonb,'{"$ref":"DiscoveryPage"}'::jsonb,false) ON CONFLICT DO NOTHING`,
    );
    await scoped(db, 'dizzle', async (tx) => {
      await tx.execute(
        sql`INSERT INTO tool_grants(id,workspace_id,agent_id,tool_id,workflow_key) VALUES(${`dizzle-${source}-grant`},'dizzle','dizzle-discovery',${tool},'lead-discovery-v1') ON CONFLICT DO NOTHING`,
      );
    });
  }
  for (const agent of agents.filter(
    (a) => a.id === 'dizzle-enrichment' || a.parentId === 'dizzle-enrichment',
  )) {
    await db.orm.execute(
      sql`UPDATE agent_definitions SET definition=${JSON.stringify(agent)}::jsonb WHERE id=${agent.id}`,
    );
    await scoped(db, 'dizzle', async (tx) => {
      await tx.execute(
        sql`UPDATE agents SET enabled=true WHERE workspace_id='dizzle' AND id=${agent.id}`,
      );
      for (const tool of agent.tools) {
        await tx.execute(
          sql`INSERT INTO agent_tools(id,tool_key,input_schema,output_schema,requires_approval) VALUES(${tool},${tool},'{"required":["locationId"]}'::jsonb,'{"validated":true}'::jsonb,false) ON CONFLICT DO NOTHING`,
        );
        await tx.execute(
          sql`INSERT INTO tool_grants(id,workspace_id,agent_id,tool_id,workflow_key) VALUES(${agent.id + '-' + tool},'dizzle',${agent.id},${tool},'contact-enrichment-v1') ON CONFLICT DO NOTHING`,
        );
      }
    });
  }
}
