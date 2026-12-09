/** "1 job", "3 jobs"; pass the plural when it is not word + "s" ("1 reply", "2 replies"). */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}
