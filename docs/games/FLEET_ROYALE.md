# Fleet Royale

Two captains share a 10×10 ocean, three use 12×12, four use 14×14, and five or six use 16×16. The size stays fixed when captains are eliminated. Each secretly submits three straight ships of lengths 3, 2 and 2. Each overlapping square damages every ship on it. The server processes fleets in submission order. If a new ship would sink itself or another ship, it shifts to the nearest clear line, preferring its original heading on ties. Nobody sees collisions until all captains lock in. Only the owner sees the final layout.

In seat order, fire at one untried square or spend a once-per-match ability. Friendly fire is blocked. Barrage fires three consecutive fresh shots horizontally or vertically. Sonar privately records occupied enemy squares in a 3×3 area at the time of the scan. Relocate moves an untouched ship to a chosen line of untried squares. Each overlap hits both ships. There is no protection against sinking during relocation. Resolve all impacts together. Each ability takes the turn.

Hits and misses are public. Sinking a ship reveals its owner and wreck. Skip eliminated captains. The last fleet afloat wins. If a collision sinks every remaining fleet, the final captains draw. Bots and stand-ins use their own chart and public evidence. Spectators see the public chart.

The battle log shows the last 12 turns, including public shot outcomes and sinkings. Scans and relocations keep their coordinates private except for actual collision squares.

## Sudden death

Once all surviving captains have one ship, 12 consecutive turns without damage highlight the 4×4 sectors containing any unhit ship sections. Edge sectors may be smaller. The sectors narrow to 2×2 after 18 turns. Everyone sees the same sectors, including those with their own ships. A hit ends the sweep and resets the count.
