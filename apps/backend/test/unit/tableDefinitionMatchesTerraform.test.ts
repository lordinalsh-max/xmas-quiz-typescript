import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { QUIZ_LIST_INDEX, TTL_ATTRIBUTE } from '../../src/data/keys.ts';
import { tableDefinition } from '../../src/data/tableDefinition.ts';

/**
 * Integration tests build the table from tableDefinition(); Terraform builds the real one from
 * infra/live/dynamodb.tf. If they drift, tests pass against a table that doesn't exist in
 * AWS. This reads the HCL as text — crude, but enough to catch the mistakes that matter.
 */
const hcl = readFileSync(
  fileURLToPath(new URL('../../../../infra/live/dynamodb.tf', import.meta.url)),
  'utf8',
);
const def = tableDefinition('x');

describe('tableDefinition() matches infra/live/dynamodb.tf', () => {
  it('declares the same key attributes', () => {
    const hclAttributes = [
      ...hcl.matchAll(/attribute\s*{\s*name\s*=\s*"([^"]+)"\s*type\s*=\s*"([^"]+)"/g),
    ]
      .map(([, name, type]) => `${name ?? ''}:${type ?? ''}`)
      .sort();
    const codeAttributes = (def.AttributeDefinitions ?? [])
      .map((a) => `${a.AttributeName ?? ''}:${a.AttributeType ?? ''}`)
      .sort();
    expect(hclAttributes).toEqual(codeAttributes);
  });

  it('uses the same table keys', () => {
    expect(hcl).toMatch(/hash_key\s*=\s*"PK"/);
    expect(hcl).toMatch(/range_key\s*=\s*"SK"/);
    expect(def.KeySchema).toEqual([
      { AttributeName: 'PK', KeyType: 'HASH' },
      { AttributeName: 'SK', KeyType: 'RANGE' },
    ]);
  });

  it('defines the QuizList index with the same keys and projection', () => {
    const gsi = def.GlobalSecondaryIndexes?.[0];
    expect(gsi?.IndexName).toBe(QUIZ_LIST_INDEX.name);
    expect(hcl).toContain(`name = "${QUIZ_LIST_INDEX.name}"`);
    for (const key of gsi?.KeySchema ?? []) {
      expect(hcl).toMatch(
        new RegExp(
          `attribute_name\\s*=\\s*"${key.AttributeName ?? ''}"\\s*key_type\\s*=\\s*"${key.KeyType ?? ''}"`,
        ),
      );
    }
    const projected = /non_key_attributes\s*=\s*\[([^\]]*)\]/.exec(hcl)?.[1] ?? '';
    const hclProjected = [...projected.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    expect(hclProjected).toEqual([...(gsi?.Projection?.NonKeyAttributes ?? [])].sort());
  });

  it('enables TTL on the attribute the code writes', () => {
    expect(hcl).toMatch(
      new RegExp(`ttl\\s*{\\s*attribute_name\\s*=\\s*"${TTL_ATTRIBUTE}"\\s*enabled\\s*=\\s*true`),
    );
  });
});
