/** Ids are 4-byte integers: Postgres fails on a bigger number, so ask this before a query with an id from a URL. */
export const isDbId = (id: number) => Number.isInteger(id) && id > 0 && id <= 2_147_483_647;
