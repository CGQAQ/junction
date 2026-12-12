export interface CommandEntry { name: string; summary: string }

// Group quoted arguments for jj. No shell expansion, pipes or substitutions.
// Keep literal backslashes in paths unless escaping a quote or a backslash.
export function parseArgs(text: string) {
  const args: string[] = []
  let quote = '', value = '', started = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (!quote && /\s/.test(ch)) {
      if (started) args.push(value)
      started = false
      value = ''
      continue
    }
    started = true
    if (ch === quote) quote = ''
    else if (!quote && (ch === "'" || ch === '"')) quote = ch
    else if (ch === '\\' && quote !== "'" && ['"', '\\', ...(quote ? [] : ["'", ' '])].includes(text[i+1])) value += text[++i]
    else value += ch
  }
  if (quote) throw new Error('Close the quoted argument.')
  if (started) args.push(value)
  return args
}
