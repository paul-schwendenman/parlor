# Battleship

The classic two-player naval guessing game on a 10×10 grid (rows A–J, columns 1–10).

## Setup

Each admiral secretly places five straight ships, across or down: Carrier (5), Battleship (4), Cruiser (3), Submarine (3) and Destroyer (2). Ships may touch but cannot share a square. Shuffle places a random legal fleet. Firing starts once both fleets are locked in.

## Play

Turns strictly alternate, one shot each, and the first seat fires first. Every shot is reported as a hit or a miss. When the last square of a ship is hit, the ship is announced as sunk and its squares are shown to everyone. The first player to sink all five enemy ships (17 squares) wins, and both fleets are then revealed.

## Hidden information

Only a fleet's owner sees ships that are still afloat. Spectators see shots and sunk ships only.

## Bots

Bots deploy a random fleet. They aim by counting every way each surviving ship could still fit around the known misses and sunk ships, and they fire at the square most placements cover. While a hit is still unexplained, they only count placements through those hits, so they follow up hits and extend lines. A bot can fill a seat or take over for a disconnected player.
