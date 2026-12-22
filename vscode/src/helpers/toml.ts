/**
 * A TOML text with the table `[name]` replaced by `body` (its lines), or
 * without the table for null. Everything else stays exactly as it is: the file
 * is the user's, with their comments and order.
 */
export function withTomlTable(text: string, name: string, body: string[] | null): string {
  const kept: string[] = [];
  let inTable = false;
  for (const line of text.split('\n')) {
    if (/^\s*\[/.test(line)) inTable = line.trim() === `[${name}]`;
    if (!inTable) kept.push(line);
  }
  const rest = kept.join('\n').trimEnd();
  if (!body) return rest ? rest + '\n' : '';
  return `${rest ? rest + '\n\n' : ''}[${name}]\n${body.join('\n')}\n`;
}
