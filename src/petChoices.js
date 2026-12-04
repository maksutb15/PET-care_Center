export function petChoices(pets, tr, formatDay) {
  const seen = new Set()
  const repeated = new Set()
  const shortIds = new Set()
  const collidingIds = new Set()
  const nameKey = pet => pet.name.trim().normalize('NFKC').toLowerCase()

  for (const pet of pets) {
    const name = nameKey(pet)
    const shortId = pet.id.slice(0, 8)
    if (seen.has(name)) repeated.add(name)
    if (shortIds.has(shortId)) collidingIds.add(shortId)
    seen.add(name)
    shortIds.add(shortId)
  }

  return new Map(pets.map(pet => {
    const parts = [pet.species && tr(pet.species), pet.breed]
    if (repeated.has(nameKey(pet))) {
      if (pet.date_of_birth) parts.push(formatDay(pet.date_of_birth))
      const shortId = pet.id.slice(0, 8)
      parts.push('#' + (collidingIds.has(shortId) ? pet.id : shortId))
    }
    const detail = parts.filter(Boolean).join(' · ')
    return [pet.id, { detail, label: [pet.name, detail].filter(Boolean).join(' · ') }]
  }))
}
