export function attributesFromRows(rows) {
  const entries = []
  const keys = new Set()
  for (const { key, value } of rows) {
    const name = key.trim()
    if (!name && !value) continue
    if (!name) throw new Error('Enter a parameter name for every value.')
    if (keys.has(name)) throw new Error(`Parameter "${name}" is repeated. Use unique names.`)
    keys.add(name)
    entries.push([name, value])
  }
  return Object.fromEntries(entries)
}
