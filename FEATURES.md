# Character Selection: Features

Foundry VTT module for letting players pick their character from a GM-curated list. Compatible with Foundry v13 to v14.

## For the GM
- **Setup window:** choose which actors are offered to players. Drag actors in from the sidebar or add them from a list.
- **Per-character description:** write a short blurb for each offered character; players see it while browsing.
- **Save or start:** save the setup for later, or save and start the selection in one click.
- **Control window:** during a selection, see every player and which character they currently hold, or "no choice yet".
- **Conclude:** assigns each chosen character to the player who picked it (actor ownership and the user's assigned character are set automatically). Warns if some players have not chosen.
- **Cancel:** ends the selection without assigning anything.
- **Locked setup:** setup cannot be changed while a selection is in progress.

## For players
- **Browse:** a window lists the available characters with their descriptions.
- **View sheet:** open any character's sheet before deciding.
- **Select / undo:** pick one character; click again to undo. You can change your mind until the GM concludes.
- **Live availability:** characters already taken show who chose them; two players cannot hold the same character.

## Themes
Selectable world setting that applies to all players: Default (Foundry), Fantasy, Sci-Fi, Cyberpunk, Fighting Game, JRPG, Retro 8-bit. Matching open-licensed fonts are bundled (see `fonts/README.md`).

## Technical
- System agnostic.
- Uses module sockets so player choices are processed by a connected GM.
- Languages: English.
