// The gene pool: how varied the crew's lineage is, from 0 to GENE_POOL_MAX.
// Births move it in a generation turn (src/generation/gene-pool.ts holds the
// rules); a watch carries it unchanged (docs/adr/0007). Here because the ship
// starts with it and sim can't import generation.

export const GENE_POOL_START = 60;
export const GENE_POOL_MAX = 100;
