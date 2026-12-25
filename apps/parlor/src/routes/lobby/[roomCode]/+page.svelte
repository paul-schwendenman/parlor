<script lang="ts">
  import ParlorMark from '$lib/components/ui/ParlorMark.svelte';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { onMount, tick, untrack } from 'svelte';
  import { browser } from '$app/environment';
  import { lobbyState } from '$lib/stores/lobbyStore.svelte.js';
  import { gameState } from '$lib/stores/gameStore.svelte.js';
  import { playerState } from '$lib/stores/playerStore.svelte.js';
  import { connectionState } from '$lib/stores/connectionStore.svelte.js';
  import { getSocket, ballotAction, readyAction, roomExistsAction, setHouseRuleAction, startGameAction } from '$lib/stores/socketClient.js';
  import { catalog as games, findGame, minutesRange, playerCount, playersNeeded, type CatalogGame } from '$lib/games/catalog.js';
  import { MAX_BOTS, ROOM_CODE_LENGTH, houseRuleChoice, type HouseRule, type LobbyPlayer } from '@parlor/game-types';
  import { seatTone, initial } from '@parlor/ui';
  import LeaveRoomButton from '$lib/components/LeaveRoomButton.svelte';
  import RulesModal from '$lib/components/lobby/RulesModal.svelte';
  import RulesContent from '$lib/components/lobby/RulesContent.svelte';
  import QrModal from '$lib/components/lobby/QrModal.svelte';
  import PlayerActions from '$lib/components/lobby/PlayerActions.svelte';
  import FindGameSheet from '$lib/components/lobby/FindGameSheet.svelte';
  import { tableFromDeal } from '$lib/games/table.js';
  import { loadGameView } from '$lib/games/views.js';

  // While voting there is no game to size the room by, so Add bot stops at the
  // largest table any game in the catalogue can seat.
  const votingSeatCap = Math.max(...games.map(game => game.maxPlayers));

  let roomCode = $derived($page.params.roomCode ?? '');
  /** Why this page can't show the room: it's gone, or we couldn't check. */
  let roomMissing = $state<'gone' | 'unchecked' | null>(null);
  let copyStatus = $state<'idle' | 'copied' | 'failed'>('idle');
  /** Which invite button was used, so a copy failure shows beside it. */
  let copyFrom = $state<'lid' | 'bar'>('lid');
  let botError = $state('');
  let ballotError = $state('');
  let ballotPending = $state(false);
  let houseRulePending = $state(false);
  let houseRuleError = $state('');
  let gameHeading = $state<HTMLHeadingElement>();
  /** Room notices sit just under the lid here, so they never cover Leave room or the code. */
  let lidHeight = $state(0);
  $effect(() => {
    if (!lidHeight) return;
    const root = document.documentElement;
    root.style.setProperty('--room-toast-top', `${lidHeight + 8}px`);
    return () => root.style.removeProperty('--room-toast-top');
  });
  let ballotHeading = $state<HTMLHeadingElement>();

  onMount(() => {
    if (browser) getSocket();
  });

  $effect(() => {
    // State arrived (or we already have an identity): we are in this room.
    if (playerState.roomCode === roomCode) {
      roomMissing = null;
      return;
    }
    if (connectionState.status !== 'connected') return;
    // Wait for the reconnect handshake: a returning player is recognised there.
    if (connectionState.reconnectPending) return;
    // No seat here (a pasted link, or a seat that expired). If the room is
    // live, send them to the join form with the code filled in; only a room
    // that is really gone gets the not-found page.
    const code = roomCode;
    let cancelled = false;
    void roomExistsAction(code).then((exists) => {
      if (cancelled || playerState.roomCode === code) return;
      if (exists) {
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve('/') plus a query string
        goto(`${resolve('/')}?join=${encodeURIComponent(code)}`, { replaceState: true }).catch(console.error);
      } else {
        roomMissing = exists === false ? 'gone' : 'unchecked';
        retryInput = code;
        retryError = '';
      }
    });
    return () => {
      cancelled = true;
    };
  });

  // The not-found page's code field: retype a code with a typo and join.
  let retryInput = $state('');
  let retryError = $state('');
  let retryPending = $state(false);

  async function retryCode(event: SubmitEvent) {
    event.preventDefault();
    if (retryPending) return;
    const code = retryInput.trim().toUpperCase();
    if (code.length !== ROOM_CODE_LENGTH) {
      retryError = `Room codes have ${ROOM_CODE_LENGTH} letters and numbers.`;
      return;
    }
    retryError = '';
    retryPending = true;
    const exists = await roomExistsAction(code);
    retryPending = false;
    if (exists) {
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve('/') plus a query string
      await goto(`${resolve('/')}?join=${encodeURIComponent(code)}`);
    } else {
      retryError = exists === false
        ? `There's no room ${code} either. Check the code and try again.`
        : "Couldn't check that code. Check your connection and try again.";
    }
  }

  $effect(() => {
    if (playerState.roomCode === roomCode && (lobbyState.gameStarting || gameState.view)) {
      goto(resolve('/game/[roomCode]', { roomCode })).catch(console.error);
    }
  });

  let isHost = $derived(!!playerState.id && lobbyState.hostId === playerState.id);
  let spectator = $derived(playerState.roomCode === roomCode && !playerState.id);
  let me = $derived(lobbyState.players.find(p => p.id === playerState.id));
  let selectedGame = $derived(findGame(lobbyState.selectedGameId));
  // Fetch the chosen board while everyone is still getting ready, so Start opens straight onto it.
  $effect(() => {
    if (lobbyState.selectedGameId) void loadGameView(lobbyState.selectedGameId)?.catch(() => {});
  });
  let houseRules = $derived(lobbyState.houseRules?.gameId === selectedGame?.id ? lobbyState.houseRules?.values : undefined);
  let showSharedScreen = $derived(isHost && selectedGame?.displayModes.includes('jackbox'));
  let gameSupportsAI = $derived(selectedGame?.supportsBots ?? false);
  let botCount = $derived(lobbyState.players.filter(p => p.isBot).length);
  let hasBots = $derived(botCount > 0);
  let botsBlockStart = $derived(hasBots && !!selectedGame && !gameSupportsAI);
  let canStart = $derived(lobbyState.canStart && !!lobbyState.selectedGameId && !botsBlockStart);
  let ballot = $derived(lobbyState.ballot);
  let availableGames = $derived(ballot?.sharedScreenOnly
    ? games.filter(game => game.displayModes.includes('jackbox'))
    : games);
  let seatCount = $derived(lobbyState.players.length);
  let hostName = $derived(lobbyState.players.find(p => p.id === lobbyState.hostId)?.name ?? 'the host');
  /**
   * "Tap" on a touch screen, "Click" with a mouse. Phones are the common case,
   * so that's the default until the browser says otherwise.
   */
  let tapWord = $state<'Tap' | 'Click'>('Tap');
  onMount(() => {
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) tapWord = 'Click';
  });
  // The phone strip shows at most five tokens so it never wraps: four faces and
  // a "+N" when the room is bigger than that.
  const STRIP_MAX = 5;
  let stripShown = $derived(
    lobbyState.players.length > STRIP_MAX ? lobbyState.players.slice(0, STRIP_MAX - 1) : lobbyState.players,
  );
  let stripRest = $derived(lobbyState.players.slice(stripShown.length));
  /** Up to four people, by first name (bots keep their full "Bot Alice"); '' for a bigger room. */
  const STRIP_NAMES_MAX = 4;
  let stripNames = $derived(seatCount > 1 && seatCount <= STRIP_NAMES_MAX
    ? nameList(lobbyState.players.map(p => ({ name: p.isBot ? p.name : p.name.trim().split(/\s+/)[0] })))
    : '');

  // Ballot. Every game is ranked by votes, playable or not, so the summary
  // never hides a leader; what stands in its way is said alongside it.
  let votes = $derived(ballot?.votes ?? {});
  /**
   * After "Change game" the confirmed game stays the room's game: it leads
   * until a vote puts another game ahead, and wins ties it is part of (after
   * the host's own vote). Keeping it restores the room exactly.
   */
  let currentGame = $derived(findGame(ballot?.currentGameId));
  let myVoteGame = $derived(findGame(ballot?.myVote));
  /**
   * The current game, only while the room can still seat it. A room that has
   * outgrown it (more people, or bots it can't use) can't keep it, so it
   * loses its default lead and its tie-break. Too few players doesn't count:
   * that is fixed after keeping, with an invite or a bot.
   */
  let keepableGame = $derived(currentGame && canPlay(currentGame) ? currentGame : undefined);
  /**
   * The host picks; everyone else suggests. The host's own ballot entry is
   * their pick (PLAY follows it), so it never counts as a suggestion.
   */
  let hostPick = $derived(lobbyState.hostId ? findGame(votes[lobbyState.hostId]) : undefined);
  let suggesters = $derived(lobbyState.players.filter(p => p.id !== lobbyState.hostId));
  function suggestionsFor(gameId: string): LobbyPlayer[] {
    return suggesters.filter(p => votes[p.id] === gameId);
  }
  let suggestionTotals = $derived(new Map(availableGames.map(game => [game.id, suggestionsFor(game.id).length])));
  let anyVotes = $derived(availableGames.some(game => (suggestionTotals.get(game.id) ?? 0) > 0));
  let votesCast = $derived(availableGames.reduce((sum, game) => sum + (suggestionTotals.get(game.id) ?? 0), 0));
  let topVotes = $derived(Math.max(0, ...availableGames.map(game => suggestionTotals.get(game.id) ?? 0)));
  let leaders = $derived.by(() => {
    if (!topVotes) return keepableGame ? [keepableGame] : [];
    return availableGames.filter(game => (suggestionTotals.get(game.id) ?? 0) === topVotes);
  });
  let suggestionsAhead = $derived(currentGame && topVotes > (suggestionTotals.get(currentGame.id) ?? 0) ? leaders : []);
  let suggestionNote = $derived(suggestionsAhead.map(game => `${nameList(suggestionsFor(game.id))} suggested ${game.name}.`).join(' '));
  /**
   * The table: a short list everyone sees (games played here, a few picks
   * that seat the room, then anything suggested from the sheet). The whole
   * shelf is one tap away in "Find another game". See DISCOVERY-PLAN Phase 5.
   */
  let suggestedIds = $derived(new Set(availableGames.filter(game => (ballot?.totals[game.id] ?? 0) > 0).map(game => game.id)));
  // Dealt by the server once per round, so it holds still as people join.
  let shelfGames = $derived(ballot ? tableFromDeal(availableGames, ballot.table, {
    currentGameId: ballot.currentGameId,
    suggested: suggestedIds,
  }) : []);
  /** How often this room has played each game, for "Played here" notes. */
  let playedCounts = $derived(new Map((ballot?.played ?? []).map(entry => [entry.gameId, entry.count])));
  /** Games the room could play, or grow into with bots: the sheet's starting count. */
  // The whole shelf: it doesn't change as people join (the sheet's own
  // heading says how many seat the room).
  let findableCount = $derived(availableGames.length);
  let findOpen = $state(false);
  /** A game just suggested from the sheet: brought into view once it lands on the table. */
  let revealGameId = $state<string | null>(null);
  /** The host is the only one here: invite first, and vote while waiting. */
  let alone = $derived(seatCount === 1);
  /**
   * A fit note only helps when it tells games apart. When every game on the
   * shelf just needs more people (always so for a host alone), the invite
   * prompt says it once and the metadata chips carry the counts.
   */
  let hideFitNotes = $derived.by(() => {
    if (!shelfGames.length) return false;
    if (shelfGames.every(game => seatCount < game.minPlayers)) return true;
    const notes = shelfGames.map(fitNote);
    return notes.every(note => note && note === notes[0]);
  });

  /** The sheet's note: what a game still needs, and that bots can fill it. */
  function sheetNote(game: CatalogGame): string {
    const note = fitNote(game);
    return note && seatCount < game.minPlayers && game.supportsBots ? `${note} · bots can fill` : note;
  }

  function canPlay(game: CatalogGame): boolean {
    return seatCount <= game.maxPlayers && (!hasBots || !!game.supportsBots);
  }

  /**
   * Why the room can't keep (or start) this game as it stands, naming who has
   * to go: "Hearts seats 4. Remove 2 bots to keep it." '' when it fits.
   */
  function keepBlockReason(game: CatalogGame): string {
    const over = seatCount - game.maxPlayers;
    if (over > 0) {
      const seats = `${game.name} seats ${seatsPhrase(game.minPlayers, game.maxPlayers)}`;
      if (botCount >= over) return `${seats}. Remove ${over} ${over === 1 ? 'bot' : 'bots'} to keep it.`;
      return `${seats}, and ${seatCount - botCount} people are here. Pick another game.`;
    }
    if (hasBots && !game.supportsBots) return `${game.name} doesn't use bots. Remove them to keep it.`;
    return '';
  }

  /** "1 suggestion", "2 suggestions", "2 of 3 suggestions". */
  function voteCount(count: number): string {
    return count === votesCast ? `${count} ${count === 1 ? 'suggestion' : 'suggestions'}` : `${count} of ${votesCast} suggestions`;
  }

  /** What stands between the room and this game, as a short note ('' if nothing). */
  function fitNote(game: CatalogGame): string {
    if (seatCount > game.maxPlayers) return `Seats ${seatsPhrase(game.minPlayers, game.maxPlayers)}`;
    if (seatCount < game.minPlayers) return playersNeeded(game.minPlayers - seatCount);
    if (hasBots && !game.supportsBots) return 'No bots';
    return '';
  }

  let leadSummary = $derived.by(() => {
    if (leaders.length > 1) {
      return `Tied · ${leaders.map(game => game.name).join(', ')}, ${topVotes} ${topVotes === 1 ? 'suggestion' : 'suggestions'} each`;
    }
    const lead = leaders[0];
    // A reopened ballot whose current game no longer fits has no default.
    if (!lead) return currentGame ? 'No suggestions yet' : '';
    if (!anyVotes) return `Current game · ${lead.name}`;
    const note = seatCount > lead.maxPlayers ? 'too many players' : fitNote(lead).toLowerCase();
    return `Most suggested · ${lead.name}, ${voteCount(topVotes)}${note ? ` (${note})` : ''}`;
  });

  /**
   * Under the host's pick, what everyone else suggested, as one quiet line:
   * "Joe and Ana suggested Love Letter. You suggested Boggle." When you agree
   * with someone it's one sentence: "You and Ruth suggested Quixx."
   */
  let suggestionAside = $derived.by(() => {
    if (!hostPick) return '';
    const mine = !isHost && myVoteGame && myVoteGame !== hostPick ? myVoteGame : undefined;
    const lines = availableGames
      .map(game => ({ game, others: suggestionsFor(game.id).filter(p => p.id !== me?.id) }))
      .filter(({ others }) => others.length)
      .map(({ game, others }) => game === hostPick
        ? `${nameList(others)} suggested it too.`
        : game === mine
          ? `${nameList([{ name: 'You' }, ...others])} suggested ${game.name}.`
          : `${nameList(others)} suggested ${game.name}.`);
    if (mine && !suggestionsFor(mine.id).some(p => p.id !== me?.id)) lines.push(`You suggested ${mine.name}.`);
    return lines.join(' ');
  });

  /**
   * Screen readers hear the headline only when it changes: the host's pick
   * once there is one, else the leader (or the set of tied games). Not every
   * vote.
   */
  let leaderKey = $derived(ballot
    ? hostPick ? `pick:${hostPick.id}` : leaders.map(game => game.id).join(',')
    : null);
  let leaderAnnouncement = $state('');
  let lastLeaderKey: string | null = null;
  $effect(() => {
    const key = leaderKey;
    if (key === null) {
      leaderAnnouncement = '';
    } else if (lastLeaderKey !== null && key !== lastLeaderKey) {
      leaderAnnouncement = untrack(() => hostPick
        ? `${isHost ? 'Your pick' : `${hostName}’s pick`}: ${hostPick.name}.`
        : leaders.length > 1
          ? `Tied: ${nameList(leaders)}.`
          : leaders[0] ? `Most suggested: ${leaders[0].name}.` : 'No game is suggested most.');
    }
    lastLeaderKey = key;
  });

  /** "Margaret", "Margaret and Joe", "Margaret, Joe and Ann". */
  function nameList(list: { name: string }[]): string {
    const names = list.map(p => p.name);
    return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  }

  /** "Hearts: current game, Margaret's pick, 2 suggestions, Joe and Ann. Needs 1 more player." */
  function rowLabel(game: CatalogGame, voters: LobbyPlayer[]): string {
    const count = voters.length === 0 ? 'no suggestions' : `${voters.length} ${voters.length === 1 ? 'suggestion' : 'suggestions'}, ${nameList(voters)}`;
    const pick = game === hostPick ? (isHost ? 'your pick, ' : `${hostName}'s pick, `) : '';
    const note = fitNote(game);
    return `${game.name}: ${game === currentGame ? 'current game, ' : ''}${pick}${count}.${note ? ` ${note}.` : ''}`;
  }

  /** Bot names already carry the word ("Bot Alice"), so the role isn't repeated. */
  function isBotName(name: string): boolean {
    return /^bot\b/i.test(name.trim());
  }

  /** A player's colour, kept from when they joined (see `LobbyPlayer.tone`). */
  function seatOf(player: LobbyPlayer): string {
    return player.isBot ? 'ink' : seatTone(player.tone ?? lobbyState.players.indexOf(player));
  }

  // The host's one Play button follows the host's pick. With no pick yet it
  // offers what the room suggested most: the current game when it is tied
  // in, else the first one the room can play.
  let playTarget = $derived(hostPick
    ?? leaders.find(game => game === keepableGame)
    ?? leaders.find(canPlay) ?? leaders[0]);
  /**
   * The target is the game the room already has. Play stays off (Keep, on the
   * current-game panel, is how the host backs out) so there's one Keep, not two.
   */
  let playKeeps = $derived(!!playTarget && playTarget === keepableGame);
  let playHint = $derived.by(() => {
    const game = playTarget;
    if (!game) return 'Pick a game to play.';
    if (playKeeps) return hostPick ? `${game.name} is already the game. Keep it above.` : `${game.name} stays unless you pick another game.`;
    if (seatCount > game.maxPlayers) {
      return `${game.name} seats ${seatsPhrase(game.minPlayers, game.maxPlayers)}. ${hasBots ? 'Remove a bot or pick' : 'Pick'} another game.`;
    }
    if (hasBots && !game.supportsBots) return `${game.name} doesn't use bots. Remove them or pick another game.`;
    if (!hostPick && leaders.length > 1) {
      return `Tied with ${nameList(leaders.filter(g => g !== game))}. Pick one to settle it.`;
    }
    if (seatCount < game.minPlayers) {
      return `${game.name} ${playersNeeded(game.minPlayers - seatCount).toLowerCase()}. Invite someone or add a bot.`;
    }
    return '';
  });
  let playEnabled = $derived(!!playTarget && !playKeeps && canPlay(playTarget));
  /**
   * Playing a game other than the current one clears every guest's Ready.
   * When anyone is ready for the current game, the hint says so first.
   */
  let readyGuests = $derived(lobbyState.players.filter(p => !p.isBot && p.isReady && p.id !== lobbyState.hostId));
  let replaceNote = $derived(currentGame && playEnabled && playTarget && playTarget !== currentGame && readyGuests.length
    ? `Everyone gets ready again for ${playTarget.name}.`
    : '');
  let playLine = $derived([playHint, replaceNote].filter(Boolean).join(' '));
  let ballotTitle = $derived(isHost ? 'Pick a game' : spectator ? 'Choosing a game' : 'Suggest a game');
  let ballotIntro = $derived(spectator
    ? `${hostName} picks the game.`
    : isHost
      ? `${tapWord} a game to pick it, and again to undo.${alone ? '' : ' Everyone else can suggest one.'}`
      : `${tapWord} a game to suggest it, and again to undo. ${hostName} picks what to play.`);
  // Seats: once a game is confirmed, the list fills out to its minimum with
  // open seats, and says how much room is left up to its maximum.
  let openSeats = $derived(selectedGame ? Math.max(0, selectedGame.minPlayers - seatCount) : 0);
  let openSeatNumbers = $derived(Array.from({ length: openSeats }, (_, k) => seatCount + k + 1));
  let seatsLeft = $derived(selectedGame ? Math.max(0, selectedGame.maxPlayers - seatCount) : 0);
  let overBy = $derived(selectedGame ? Math.max(0, seatCount - selectedGame.maxPlayers) : 0);
  let seatCap = $derived(selectedGame?.maxPlayers ?? votingSeatCap);
  /** Bots are an option for this room at all (the game uses them, or none is chosen yet). */
  let botsAllowed = $derived(!selectedGame || gameSupportsAI);
  /** Why Add bot is off right now, or '' when the host can add one. */
  let botBlockReason = $derived.by(() => {
    if (seatCount >= seatCap) {
      if (selectedGame) {
        return `${selectedGame.name} seats ${seatsPhrase(selectedGame.minPlayers, selectedGame.maxPlayers)}, and every seat is taken.`;
      }
      return hasBots
        ? `That's a full table: no game here seats more than ${votingSeatCap}. Remove a bot to make room for a friend.`
        : `That's a full table: no game here seats more than ${votingSeatCap}.`;
    }
    if (botCount >= MAX_BOTS) return `Rooms can have ${MAX_BOTS} bots at most. Invite someone for the next seat.`;
    return '';
  });
  let botCanFill = $derived(botsAllowed && botCount < MAX_BOTS);
  /** Every seat is taken: Add bot can't help, so it isn't shown at all. */
  let seatsFull = $derived(seatCount >= seatCap);

  function seatsPhrase(min: number, max: number): string {
    return min === max ? `${max}` : `up to ${max}`;
  }

  /** "Joe", "Joe and Ann", or "3 players". */
  function who(list: LobbyPlayer[]): string {
    return list.length <= 2 ? list.map(p => p.name).join(' and ') : `${list.length} players`;
  }

  // Humans the start is waiting on. The host's START is their ready, so they
  // never count; bots are always ready.
  let awayPlayers = $derived(lobbyState.players.filter(p => !p.isBot && !p.connected));
  let notReady = $derived(lobbyState.players.filter(p => !p.isBot && p.connected && !p.isReady
    && p.id !== lobbyState.hostId));

  // Order: seats, then bots the game can't use, then readiness.
  let startHint = $derived.by(() => {
    if (!selectedGame) return 'Choose a game first.';
    const name = selectedGame.name;
    if (openSeats > 0) {
      const needs = selectedGame.minPlayers === selectedGame.maxPlayers
        ? `${selectedGame.minPlayers} players`
        : `at least ${selectedGame.minPlayers} players`;
      return `${name} needs ${needs}. Invite ${openSeats} more${botCanFill ? ' or add a bot' : ''}.`;
    }
    if (overBy > 0) {
      return `${name} seats ${seatsPhrase(selectedGame.minPlayers, selectedGame.maxPlayers)}. ${hasBots ? 'Remove a bot or choose' : 'Choose'} another game.`;
    }
    if (botsBlockStart) return `${name} doesn't use bots. Remove them to start.`;
    if (awayPlayers.length) {
      return offerRelease
        ? `${who(awayPlayers)} ${awayPlayers.length === 1 ? 'has' : 'have'} dropped off. Wait, or carry on and they can rejoin with the code.`
        : `Waiting for ${who(awayPlayers)} to reconnect.`;
    }
    // Said in the live hint too, so a screen reader hears the new button.
    if (notReady.length) return `Waiting for ${who(notReady)} to get ready.${offerStartAnyway ? ' You can start anyway.' : ''}`;
    return 'Getting the table ready…';
  });

  // What a guest is waiting on, naming the host. Empty while their own Ready
  // button is the next step and nothing else is in the way.
  let guestHint = $derived.by(() => {
    if (!selectedGame) return '';
    const name = selectedGame.name;
    if (openSeats > 0) {
      return `${name} needs ${playersNeeded(openSeats).replace('Needs ', '')}. Waiting for ${hostName} to invite someone${botCanFill ? ' or add a bot' : ''}.`;
    }
    if (overBy > 0) {
      return `${name} seats ${seatsPhrase(selectedGame.minPlayers, selectedGame.maxPlayers)}. Waiting for ${hostName} to make room or choose another game.`;
    }
    if (botsBlockStart) return `${name} doesn't use bots. Waiting for ${hostName} to remove them.`;
    if (!me?.isReady) return '';
    if (awayPlayers.length) return `Waiting for ${who(awayPlayers)} to reconnect.`;
    const others = notReady.filter(p => p.id !== me?.id);
    if (others.length) return `Waiting for ${who(others)} to get ready.`;
    return `Everyone's ready. Waiting for ${hostName} to start.`;
  });

  // A bot error belongs to the game or ballot it happened in.
  let roundId = $derived(ballot?.roundId ?? null);
  $effect(() => {
    void lobbyState.selectedGameId;
    void roundId;
    botError = '';
  });

  function toggleReady() {
    if (me) readyAction(!me.isReady);
  }

  async function changeHouseRule(rule: HouseRule, input: HTMLSelectElement) {
    if (!selectedGame) return;
    const gameId = selectedGame.id;
    const value = input.value;
    input.value = houseRuleChoice(rule, houseRules?.[rule.id]).value;
    houseRulePending = true;
    houseRuleError = '';
    try {
      await setHouseRuleAction(roomCode, gameId, rule.id, value);
    } catch (error) {
      if (selectedGame?.id === gameId) houseRuleError = (error as Error).message;
    } finally {
      houseRulePending = false;
    }
  }

  function startGame(anyway = false) {
    startGameAction(anyway);
  }

  /**
   * The only thing between the host and START is someone not tapping Ready.
   * The host has usually asked "everyone ready?" out loud by then, so after a
   * short wait they can start anyway (seats, bots and connections still count).
   */
  const START_ANYWAY_DELAY_MS = 8000;
  let waitingOnReady = $derived(isHost && !!selectedGame && !canStart && openSeats === 0 && overBy === 0
    && !botsBlockStart && awayPlayers.length === 0 && notReady.length > 0);
  let offerStartAnyway = $state(false);
  $effect(() => {
    if (!waitingOnReady) {
      offerStartAnyway = false;
      return;
    }
    const timer = setTimeout(() => (offerStartAnyway = true), START_ANYWAY_DELAY_MS);
    return () => clearTimeout(timer);
  });

  /**
   * Someone dropped off (a locked phone, a switched app). Their seat is held
   * for a minute; after a short wait the host can carry on without them
   * rather than stare at a disabled START.
   */
  const RELEASE_AWAY_DELAY_MS = 10000;
  let awayKey = $derived(isHost && !lobbyState.gameStarting ? awayPlayers.map(p => p.id).join(',') : '');
  let offerRelease = $state(false);
  $effect(() => {
    if (!awayKey) {
      offerRelease = false;
      return;
    }
    offerRelease = false;
    const timer = setTimeout(() => (offerRelease = true), RELEASE_AWAY_DELAY_MS);
    return () => clearTimeout(timer);
  });
  let releasePending = $state(false);
  let releaseError = $state('');

  async function releaseAway() {
    if (releasePending) return;
    releasePending = true;
    releaseError = '';
    const socket = getSocket();
    try {
      await Promise.all(awayPlayers.map(player => new Promise<void>(resolve => {
        socket.emit('lobby:releaseAway', player.id, (success, error) => {
          if (!success && error) releaseError = error;
          resolve();
        });
      })));
    } finally {
      releasePending = false;
    }
  }

  let rulesGameId = $state<string | null>(null);
  let rulesOpen = $derived(rulesGameId !== null);
  let rulesGame = $derived(findGame(rulesGameId));

  async function updateBallot(action: 'open' | 'vote' | 'confirm' | 'keep', gameId: string | null = null) {
    if (ballotPending) return;
    ballotError = '';
    ballotPending = true;
    try {
      await ballotAction(action, gameId, ballot?.roundId);
      await tick();
      if (action === 'confirm' || action === 'keep') gameHeading?.focus();
      if (action === 'open') ballotHeading?.focus();
    } catch (error) {
      ballotError = error instanceof Error ? error.message : 'Could not update your game choice.';
    } finally {
      ballotPending = false;
    }
  }

  function voteFor(gameId: string) {
    void updateBallot('vote', ballot?.myVote === gameId ? null : gameId);
  }

  /** A vote from the sheet puts the game on everyone's table; go back and show it there. */
  function suggestFromSheet(gameId: string) {
    const suggesting = ballot?.myVote !== gameId;
    voteFor(gameId);
    findOpen = false;
    if (suggesting) revealGameId = gameId;
  }

  $effect(() => {
    const id = revealGameId;
    if (!id || findOpen || !shelfGames.some(game => game.id === id)) return;
    revealGameId = null;
    void tick().then(() => {
      const row = document.getElementById(`table-row-${id}`);
      row?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      row?.querySelector<HTMLButtonElement>('button.spine-face')?.focus({ preventScroll: true });
    });
  });

  function playGame(gameId: string) {
    rulesGameId = null;
    findOpen = false;
    void updateBallot(gameId === currentGame?.id ? 'keep' : 'confirm', gameId);
  }

  function changeGame() {
    rulesGameId = null;
    void updateBallot('open');
  }

  function keepCurrentGame() {
    void updateBallot('keep');
  }

  /** The reopened ballot's panel line: who is choosing, and what happens to readiness. */
  let currentNote = $derived.by(() => {
    if (!currentGame) return '';
    // The room has outgrown it: Keep is off, and the line says what would fix it.
    if (!keepableGame) {
      if (isHost) return keepBlockReason(currentGame);
      const why = seatCount > currentGame.maxPlayers
        ? `seats ${seatsPhrase(currentGame.minPlayers, currentGame.maxPlayers)}`
        : `doesn't use bots`;
      return `${hostName} is choosing again. ${currentGame.name} ${why}, so it can't stay as things are.`;
    }
    if (isHost) return 'Choosing again. Anyone ready stays ready if you keep it.';
    if (me?.isReady) {
      // The host picked (or the room suggested) another game that could be
      // played: say what that would mean.
      const next = hostPick ?? (leaders.length === 1 ? leaders[0] : undefined);
      const ahead = next && next !== currentGame && canPlay(next) ? next : undefined;
      return ahead
        ? `${hostName} is choosing again. If ${ahead.name} is played, you'll get ready again.`
        : `${hostName} is choosing again. You stay ready if ${currentGame.name} stays.`;
    }
    return `${hostName} is choosing again. ${currentGame.name} stays unless another game is played.`;
  });

  function addBot() {
    botError = '';
    getSocket().emit('lobby:addBot', (success, error) => {
      if (!success) botError = error ?? 'Could not add a bot. Try again.';
    });
  }

  function removeBot(botId: string) {
    botError = '';
    getSocket().emit('lobby:removeBot', botId, (success, error) => {
      if (!success) botError = error ?? 'Could not remove that bot. Try again.';
    });
  }

  function legacyCopy(text: string): boolean {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    const trigger = document.activeElement;
    (trigger?.closest('dialog') ?? document.body).appendChild(area);
    area.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    return ok;
  }

  /** The invite link: the home page's join form with this code filled in. */
  let inviteUrl = $derived(browser ? `${window.location.origin}/?join=${roomCode}` : '');
  // Phones (and some desktops) have a share sheet; elsewhere we copy.
  let canShare = $state(false);
  let inviteLabel = $derived(copyStatus === 'copied' ? 'Link copied' : canShare ? 'Share invite' : 'Copy invite link');
  /** The host is the only one here: the bottom bar invites instead of playing. */
  let inviteFirst = $derived(isHost && alone);
  let qrOpen = $state(false);
  let inviteSheet = $state(false);

  function openInvite() {
    inviteSheet = true;
    qrOpen = true;
  }

  onMount(() => {
    canShare = typeof navigator.share === 'function';
  });

  async function copyLink() {
    const url = inviteUrl;
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch {
      ok = false;
    }
    // Clipboard API is missing on plain-http LAN addresses; fall back.
    if (!ok) ok = legacyCopy(url);
    copyStatus = ok ? 'copied' : 'failed';
    setTimeout(() => (copyStatus = 'idle'), ok ? 2000 : 4000);
  }

  /**
   * The one invite action, used by the lid pill and, while the host is alone,
   * the shouted button at the bottom: the share sheet where there is one,
   * otherwise copy the link.
   */
  async function shareInvite(from: 'lid' | 'bar' = 'lid') {
    copyFrom = from;
    if (!canShare) return copyLink();
    try {
      await navigator.share({
        title: 'Join my Parlor room',
        text: `Join my game room on Parlor. The code is ${roomCode}.`,
        url: inviteUrl,
      });
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await copyLink();
    }
  }
</script>

<svelte:head><title>Lobby {roomCode} - Parlor</title></svelte:head>

{#if roomMissing}
  <header class="lid">
    <div class="lid-inner">
      <div class="lid-bar">
        <a href={resolve('/')} class="wordmark"><ParlorMark />PARLOR</a>
      </div>
    </div>
  </header>
  <div class="content not-found">
    {#if roomMissing === 'gone'}
      <h1 class="not-found-title">There's no room {roomCode}.</h1>
      <p class="not-found-body">It may have ended, or the code has a typo. Check it with whoever invited you and try again.</p>
      <form class="retry-form" onsubmit={retryCode} novalidate>
        <label class="field">
          <span class="field-label">Room code</span>
          <input
            type="text"
            bind:value={retryInput}
            placeholder="ABCD"
            maxlength={ROOM_CODE_LENGTH}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            class="input-code"
            aria-invalid={!!retryError}
            aria-describedby={retryError ? 'retry-error' : undefined}
          />
        </label>
        {#if retryError}<p id="retry-error" class="action-error retry-error" role="alert">{retryError}</p>{/if}
        <button type="submit" class="btn btn-primary" aria-disabled={retryPending || undefined}>Join</button>
      </form>
      <a href={resolve('/')} class="home-link">Or start a new room</a>
    {:else}
      <h1 class="not-found-title">Couldn't open lobby {roomCode}.</h1>
      <p class="not-found-body">Check your connection, then try again.</p>
      <button type="button" class="btn btn-accent" onclick={() => location.reload()}>Try again</button>
    {/if}
  </div>
{:else}
  <!-- One line for everyone: the code is a pill, and tapping it opens the
       invite sheet (QR, share or copy), so guests can invite from here. -->
  <header class="lid" class:wide={!!selectedGame || !!ballot} bind:clientHeight={lidHeight}>
    <div class="lid-inner">
      <div class="lid-bar">
        <a href={resolve('/')} class="wordmark"><ParlorMark /><span class="wordmark-text">PARLOR</span></a>
        <button type="button" class="room-code-pill code-button" aria-label={`Room code ${roomCode}`}
          aria-describedby="code-hint" title="Invite players" onclick={openInvite}>{@render shareIcon(16)}<span class="code-letters">{#each roomCode.split('') as letter, i (i)}<span class="code-letter">{letter}</span>{/each}</span></button>
        <span class="sr-only" id="code-hint">Opens the invite sheet</span>
        {#if playerState.roomCode === roomCode}<LeaveRoomButton />{/if}
      </div>

      <span class="sr-only" aria-live="polite">
        {copyStatus === 'copied' ? 'Invite link copied' : copyStatus === 'failed' ? "Couldn't copy the link. Read the code out instead." : ''}
      </span>
    </div>
  </header>

  {#snippet shareIcon(size: number)}
    {#if canShare}
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
    {:else}
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>
    {/if}
  {/snippet}

  {#snippet qrIcon(size: number)}
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3"/><path d="M21 14v.01"/><path d="M14 21h.01"/><path d="M17.5 21H21v-3.5"/></svg>
  {/snippet}

  {#snippet screenIcon(size: number)}
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4m-4 0h8"/></svg>
  {/snippet}

  <!-- A seated host whose game has a table view: one more outlined button
       beside the invite, never in place of it. -->
  {#snippet sharedScreenLink()}
    <a class="pill invite-qr shared-screen" href={resolve('/watch/[roomCode]', { roomCode })} target="_blank" rel="noopener">
      {@render screenIcon(18)}
      Open shared screen
    </a>
  {/snippet}

  <!-- While the host is alone, inviting is the next step: the bottom bar's
       shouted button shares the invite (it is the screen's one shout, since
       PLAY / START can't do anything yet), with the QR sheet beside it. -->
  {#snippet inviteBar()}
    <div class="invite-actions">
      <button type="button" class="btn btn-primary invite-main" onclick={() => shareInvite('bar')}>{@render shareIcon(20)}{inviteLabel}</button>
      <!-- "QR code" fits beside the shout at 390px; the name says what it does. -->
      <button type="button" class="pill invite-qr" aria-label="Show QR code" onclick={() => (qrOpen = true)}>
        {@render qrIcon(18)}
        QR code
      </button>
      {#if showSharedScreen}
        {@render sharedScreenLink()}
      {/if}
    </div>
    {#if copyStatus === 'failed' && copyFrom === 'bar'}
      <p class="action-error">Couldn't copy here. Read the code out instead.</p>
    {/if}
  {/snippet}

  {#snippet addBotLine()}
    {#if isHost && botsAllowed && botBlockReason && (seatsLeft > 0 || !selectedGame)}
      <p class="seat-reason">{botBlockReason}</p>
    {/if}
    {#if botError}
      <p class="action-error" role="alert">{botError}</p>
    {/if}
  {/snippet}

  {#snippet rowFace(game: CatalogGame, voters: LobbyPlayer[], voted: boolean, crowded: boolean, inSheet: boolean)}
    {@const note = inSheet ? sheetNote(game) : hideFitNotes && !crowded ? '' : fitNote(game)}
    {@const current = game === currentGame}
    {@const played = current ? 0 : playedCounts.get(game.id) ?? 0}
    {@const onTable = inSheet && !current && shelfGames.includes(game)}
    <span class="row-head">
      <span class="row-swatch" aria-hidden="true"></span>
      <span class="row-name">{game.name}</span>
      <span class="row-meta">{playerCount(game)} · {minutesRange(game)} min</span>
    </span>
    <!-- Phones get the one-line tagline; the description would be cut off. -->
    <span class="row-desc">{game.description}</span>
    <span class="row-tagline">{game.tagline}</span>
    {@const picked = !isHost && game === hostPick}
    {#if note || voters.length || voted || current || played || onTable || picked}
      <span class="row-foot">
        {#if current}<span class="row-current">Current</span>{/if}
        {#if picked}<span class="row-current row-pick">{hostName}’s pick</span>{/if}
        {#if onTable}<span class="row-current">On the table</span>{/if}
        {#if played}<span class="row-current">Played here{played > 1 ? ` ${played}×` : ''}</span>{/if}
        {#if note}<span class="row-note">{note}</span>{/if}
        <span class="row-votes">
          {#if voted}
            <span class="your-vote">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
              {isHost ? 'Your pick' : 'You suggested'}
            </span>
          {/if}
          {#if voters.length}
            <span class="voters" aria-hidden="true">
              {#each voters as voter (voter.id)}
                <span class="voter seat-{seatOf(voter)}" title={voter.name}>{initial(voter.name)}</span>
              {/each}
            </span>
          {/if}
        </span>
      </span>
    {/if}
  {/snippet}

  {#snippet ballotRow(game: CatalogGame, crowded: boolean, inSheet = false)}
    {@const voters = suggestionsFor(game.id)}
    {@const voted = ballot?.myVote === game.id}
    {@const labelId = `${inSheet ? 'find-' : ''}votes-${game.id}`}
    <li class="spine-row {crowded ? 'crowded' : `spine-${game.shelf}`}" class:voted class:picked={!crowded && game === hostPick}
      id={inSheet ? undefined : `table-row-${game.id}`}>
      {#if me && !spectator && (!crowded || voted)}
        <button type="button" class="spine-face" aria-pressed={voted} aria-label="{isHost ? 'Pick' : 'Suggest'} {game.name}"
          aria-describedby={labelId} aria-disabled={ballotPending || undefined}
          onclick={() => (inSheet ? suggestFromSheet(game.id) : voteFor(game.id))}>
          {@render rowFace(game, voters, voted, crowded, inSheet)}
        </button>
      {:else}
        <div class="spine-face">{@render rowFace(game, voters, voted, crowded, inSheet)}</div>
      {/if}
      <span class="sr-only" id={labelId}>{rowLabel(game, voters)}</span>
      <button type="button" class="icon-btn row-help" onclick={() => (rulesGameId = game.id)} aria-label="How to play {game.name}" title="How to play {game.name}">
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17.5h.01"/></svg>
      </button>
    </li>
  {/snippet}

  {#snippet sheetRow(game: CatalogGame, crowded: boolean)}
    {@render ballotRow(game, crowded, true)}
  {/snippet}

  <div class="content" class:voting={!selectedGame && !!ballot} class:reopened={!selectedGame && !!currentGame}
    class:confirmed={!!selectedGame}>
    {#if selectedGame}
      <!-- The game's colour is a band across the top with its name; the rest
           sits on paper, so a clay game never reads as a second lid. -->
      <section class="game-panel confirmed-panel spine-{selectedGame.shelf}" aria-label="Selected game">
        <div class="game-panel-band">
          <h2 class="game-panel-name" tabindex="-1" bind:this={gameHeading}>{selectedGame.name}</h2>
        </div>
        <div class="game-panel-body">
          <div class="game-panel-text">
            <span class="game-panel-meta">{playerCount(selectedGame)} · <span class="play-time">{minutesRange(selectedGame)} min</span></span>
            <!-- What the game is, before anyone readies up: the one-line tagline
                 on a phone, the full description where the panel has a column. -->
            <p class="game-panel-tagline">{selectedGame.tagline}</p>
            <p class="game-panel-desc">{selectedGame.description}</p>
          </div>
          <div class="game-panel-actions">
            <button type="button" class="pill pill-on-spine pill-help" onclick={() => (rulesGameId = selectedGame?.id ?? null)}
              aria-label="How to play {selectedGame.name}">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><path d="M12 17.5h.01"/></svg>
              How to play
            </button>
            {#if isHost}
              <button type="button" class="pill pill-on-spine" onclick={changeGame} disabled={ballotPending}>Change game</button>
            {/if}
          </div>
        </div>
      </section>
    {:else if ballot}
      {#if currentGame}
        <!-- "Change game" reopened the ballot: the game stays on, where the
             host tapped Change, with Keep to back out. -->
        <section class="game-panel current-panel spine-{currentGame.shelf}" aria-label="Current game">
          <div class="game-panel-band">
            <h2 class="game-panel-name">{currentGame.name}</h2>
          </div>
          <div class="game-panel-body">
            <div class="game-panel-text">
              <span class="game-panel-meta">{currentNote}</span>
              {#if suggestionNote}<span class="game-panel-meta">{suggestionNote}</span>{/if}
            </div>
            {#if isHost && keepableGame}
              <button type="button" class="pill pill-on-spine" onclick={keepCurrentGame} aria-disabled={ballotPending || undefined}>Keep {currentGame.name}{suggestionsAhead.length ? ' anyway' : ''}</button>
            {/if}
          </div>
        </section>
      {/if}
      <!-- Phone: who's here, at a glance, above the ballot. Desktop shows the
           full list in the side column instead. -->
      <section class="table-strip" aria-label="Players">
        <div class="strip-bar">
          <ul class="strip-avatars">
            {#each stripShown as player (player.id)}
              <li class="avatar strip-avatar seat-{seatOf(player)}" title={player.name}>
                {#if player.isBot}
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg>
                {:else}
                  <span aria-hidden="true">{initial(player.name)}</span>
                {/if}
                {#if currentGame && player.isReady && player.id !== lobbyState.hostId}
                  <span class="strip-ready" aria-hidden="true">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                  </span>
                {/if}
                <span class="sr-only">{player.name}{player.id === lobbyState.hostId ? ', host' : ''}{player.id === playerState.id ? ', you' : ''}{player.isBot && !isBotName(player.name) ? ', bot' : ''}{currentGame && player.isReady && player.id !== lobbyState.hostId ? ', ready' : ''}</span>
              </li>
            {/each}
            {#if stripRest.length}
              <li class="avatar strip-avatar strip-more" title={stripRest.map(p => p.name).join(', ')}>
                <span aria-hidden="true">+{stripRest.length}</span>
                <span class="sr-only">and {stripRest.map(p => p.name).join(', ')}</span>
              </li>
            {/if}
          </ul>
          {#if stripNames}
            <!-- A small table reads as people, not initials: "Margaret, Joe and Ruth".
                 The avatars already give screen readers each name. -->
            <p class="strip-count strip-names" aria-hidden="true">{stripNames}</p>
          {:else}
            <p class="strip-count">{seatCount} {seatCount === 1 ? 'player' : 'players'}</p>
          {/if}
          {#if isHost && !seatsFull}
            <button type="button" class="pill pill-row" onclick={addBot} disabled={!!botBlockReason}>Add bot</button>
          {/if}
        </div>
        {@render addBotLine()}
      </section>

      <section class="picker" aria-labelledby="ballot-title">
        <h2 id="ballot-title" class="section-title" tabindex="-1" bind:this={ballotHeading}>{ballotTitle}</h2>
        <p class="ballot-intro">{ballotIntro}</p>
        {#if alone && !spectator}
          <p class="ballot-summary invite-prompt">Share the code so others can join, or add a bot.</p>
        {:else if hostPick}
          <!-- The host decides, so once they've picked, the pick is the
               headline on its game's colour; suggestions are a quiet line. -->
          <p class="ballot-summary pick-pin spine-{hostPick.shelf}">
            {isHost ? 'Your pick' : `${hostName}’s pick`} · {hostPick.name}
          </p>
          {#if suggestionAside}<p class="ballot-aside">{suggestionAside}</p>{/if}
        {:else if leadSummary}
          <!-- On a phone a single leader is pinned above the list as a small
               status strip (its colour, the standing, its voters), so it's in
               view without reordering rows under anyone's finger. -->
          {@const pinned = leaders.length === 1 ? leaders[0] : undefined}
          <p class="ballot-summary" class:lead-pin={!!pinned}>
            {#if pinned}<span class="lead-swatch spine-{pinned.shelf}" aria-hidden="true"></span>{/if}
            <span class="lead-text">{leadSummary}</span>
            {#if pinned && suggestionsFor(pinned.id).length}
              <span class="voters lead-voters" aria-hidden="true">
                {#each suggestionsFor(pinned.id) as voter (voter.id)}
                  <span class="voter seat-{seatOf(voter)}">{initial(voter.name)}</span>
                {/each}
              </span>
            {/if}
          </p>
        {/if}
        {#if myVoteGame && !hostPick}
          <p class="ballot-summary own-vote">{isHost ? 'Your pick' : 'You suggested'}: {myVoteGame.name}</p>
        {/if}
        <!-- Announced only when the leader changes; every vote would be noise. -->
        <p class="sr-only" aria-live="polite" aria-atomic="true">{leaderAnnouncement}</p>
        <ul class="picker-list">
          {#each shelfGames as game (game.id)}
            {@render ballotRow(game, seatCount > game.maxPlayers)}
          {/each}
        </ul>
        <button type="button" class="find-more" aria-haspopup="dialog" onclick={() => (findOpen = true)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <span class="find-label">Find another game</span>
          <span class="find-count">{findableCount} on the shelf</span>
        </button>
        {#if isHost}
          <!-- The one shouted action while voting: play the leader. Any other
               game the room fits can be played from its "?" rules sheet. -->
          <div class="play-bar">
            {#if inviteFirst}
              {@render inviteBar()}
            {:else if !inviteFirst}
              {#if playLine}<p class="hint" aria-live="polite">{playLine}</p>{/if}
              <!-- When the target is the current game, Keep on its panel is the
                   one way to say so; a disabled PLAY here would be a second. -->
              {#if !playKeeps}
                <button type="button" class="btn btn-primary" disabled={!playEnabled}
                  aria-disabled={ballotPending || undefined}
                  onclick={() => playTarget && playGame(playTarget.id)}>{playTarget ? `Play ${playTarget.name}` : 'Play'}</button>
              {/if}
            {/if}
          </div>
        {/if}
      </section>
    {:else}
      <p class="waiting-game">Loading game choices…</p>
    {/if}

    <!-- Players and seats -->
    <section class="players" aria-labelledby="players-title">
      <h2 id="players-title" class="section-title">
        Players
        {#if selectedGame && openSeats > 0}
          <span class="count">{seatCount} of {selectedGame.minPlayers}</span>
        {:else}
          <span class="count">{seatCount}</span>
        {/if}
      </h2>
      <ul class="player-list">
        {#each lobbyState.players as player (player.id)}
          {@const isHostRow = player.id === lobbyState.hostId}
          <li class="player" class:bot={player.isBot}>
            {#if player.isBot}
              <span class="avatar seat-ink" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/></svg>
              </span>
            {:else}
              <span class="avatar seat-{seatOf(player)}" aria-hidden="true">{initial(player.name)}</span>
            {/if}
            <span class="player-name">
              <span class="name-text" title={player.name}>{player.name}</span>
              <!-- Roles wrap as one unit so "· Host · You" never splits across lines. -->
              <span class="roles">
                {#if isHostRow}<span class="role">Host</span>{/if}
                {#if player.id === playerState.id}<span class="role">You</span>{/if}
                <!-- Bot names already say so ("Bot Alice"). -->
                {#if player.isBot && !isBotName(player.name)}<span class="role">Bot</span>{/if}
                {#if !player.connected}<span class="role">Reconnecting</span>{/if}
              </span>
            </span>
            <!-- Readiness only means something once a game is chosen, and the
                 host's START is their ready, so their row carries no chip. -->
            {#if (selectedGame || currentGame) && !isHostRow && player.connected}
              <!-- Ready is the felt chip; waiting is plain text, so it never
                   looks like something to tap. -->
              {#if player.isReady}
                <span class="status is-ready">Ready</span>
              {:else}
                <span class="status-wait">Not ready yet</span>
              {/if}
            {/if}
            {#if isHost && !player.isBot && player.connected && player.id !== playerState.id}
              <PlayerActions playerId={player.id} playerName={player.name} />
            {/if}
            {#if isHost && player.isBot}
              <button type="button" class="icon-btn" onclick={() => removeBot(player.id)} aria-label="Remove {player.name}" title="Remove {player.name}">
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
              </button>
            {/if}
          </li>
        {/each}
        {#each openSeatNumbers as seat (seat)}
          <li class="player open-seat">
            <span class="avatar seat-open" aria-hidden="true">{seat}</span>
            <span class="player-name"><span class="name-text">Open seat</span></span>
            {#if isHost && gameSupportsAI}
              <button type="button" class="pill pill-row" onclick={addBot} disabled={!!botBlockReason} aria-label="Add bot to seat {seat}">Add bot</button>
            {/if}
          </li>
        {/each}
      </ul>

      {#if selectedGame && openSeats === 0}
        {#if seatsLeft > 0 || (isHost && gameSupportsAI)}
          <div class="seat-line">
            <p>{seatsLeft > 0 ? `Room for ${seatsLeft} more` : `All ${seatCount} seats are taken`}</p>
            {#if isHost && gameSupportsAI && !seatsFull}
              <button type="button" class="pill pill-row" onclick={addBot} disabled={!!botBlockReason}>Add bot</button>
            {/if}
          </div>
        {/if}
      {:else if !selectedGame && ballot && isHost && !seatsFull}
        <!-- The invitation to add bots only while one can be added. -->
        <div class="seat-line voting-bots">
          <p>{botBlockReason ? '' : 'Short on players? Bots can fill seats.'}</p>
          <button type="button" class="pill pill-row" onclick={addBot} disabled={!!botBlockReason}>Add bot</button>
        </div>
      {/if}
      <div class:voting-bots={!selectedGame}>{@render addBotLine()}</div>
    </section>

    <!-- Actions -->
    <section class="actions" aria-label="Lobby actions">
      {#if selectedGame?.houseRules?.length}
        <fieldset class="house-rules">
          <legend>House rules</legend>
          {#each selectedGame.houseRules as rule (rule.id)}
            {@const choice = houseRuleChoice(rule, houseRules?.[rule.id])}
            {#if isHost}
              <label class="house-rule">
                <span>{rule.label}</span>
                <select value={choice.value} aria-describedby="rule-{rule.id}-description"
                  disabled={houseRulePending || ballotPending || lobbyState.gameStarting || connectionState.status !== 'connected'}
                  onchange={(event) => void changeHouseRule(rule, event.currentTarget)}>
                  {#each rule.choices as option (option.value)}
                    <option value={option.value}>{option.label}</option>
                  {/each}
                </select>
              </label>
            {:else}
              <p class="house-rule"><span>{rule.label}</span><strong>{choice.label}</strong></p>
            {/if}
            <p class="house-rule-description" id="rule-{rule.id}-description" aria-live="polite">{choice.description}</p>
          {/each}
          {#if houseRuleError}<p class="action-error" role="alert">{houseRuleError}</p>{/if}
        </fieldset>
      {/if}
      {#if lobbyState.gameStarting}
        <p class="starting" role="status">Game starting…</p>
      {/if}

      {#if spectator}
        <p class="hint">Watching as spectator</p>
      {:else if selectedGame && isHost}
        {#if canStart}
          <p class="all-ready" aria-live="polite">
            <span class="all-ready-check" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.25" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
            </span>
            Everyone's ready
          </p>
        {:else}
          <p class="hint" id="start-hint" aria-live="polite">{startHint}</p>
          {#if offerRelease && awayPlayers.length}
            <button type="button" class="pill pill-row start-anyway" aria-describedby="start-hint"
              onclick={releaseAway} disabled={releasePending || lobbyState.gameStarting}>Continue without {who(awayPlayers)}</button>
          {/if}
          {#if releaseError}<p class="action-error" role="alert">{releaseError}</p>{/if}
          {#if offerStartAnyway}
            <button type="button" class="pill pill-row start-anyway" aria-describedby="start-hint"
              onclick={() => startGame(true)} disabled={houseRulePending || ballotPending || lobbyState.gameStarting}>Start anyway</button>
          {/if}
        {/if}
        {#if inviteFirst}
          {@render inviteBar()}
        {/if}
        {#if !inviteFirst || canStart}
          <button type="button" class="btn btn-primary" onclick={() => startGame()}
            disabled={!canStart || houseRulePending || ballotPending || lobbyState.gameStarting}>Start Game</button>
        {/if}
      {:else if selectedGame}
        {#if guestHint}<p class="hint" aria-live="polite">{guestHint}</p>{/if}
        <!-- One toggle: READY is the guest's shout; once pressed it settles
             into a felt "Ready" with a check, and pressing it again undoes it. -->
        <button type="button" class="btn ready-toggle" class:btn-primary={!me?.isReady} class:is-ready={me?.isReady}
          aria-pressed={!!me?.isReady} aria-describedby={me?.isReady ? 'ready-undo' : undefined}
          disabled={!me} onclick={toggleReady}>
          {#if me?.isReady}
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          {/if}
          Ready
        </button>
        {#if me?.isReady}
          <p class="hint ready-undo" id="ready-undo">{tapWord} again if you're not ready.</p>
        {/if}
      {/if}

      {#if showSharedScreen && !inviteFirst}
        <!-- The lid already has the invite; this adds the table screen. -->
        <div class="invite-actions">{@render sharedScreenLink()}</div>
      {/if}

      {#if ballotError}
        <p class="action-error" role="alert">{ballotError}</p>
      {/if}
      {#if connectionState.actionError}
        <p class="action-error" role="alert">{connectionState.actionError}</p>
      {/if}
    </section>

    {#if selectedGame}
      <!-- Wide screens: while the table gets ready, the rules are right there
           (phones open them from "How to play"). -->
      <section class="table-rules" aria-labelledby="table-rules-title">
        <h2 id="table-rules-title" class="section-title">How to play {selectedGame.name}</h2>
        <RulesContent gameId={selectedGame.id} {houseRules} />
      </section>
    {/if}
  </div>

  <QrModal open={qrOpen} url={inviteUrl} {roomCode}
    shareLabel={inviteSheet ? inviteLabel : undefined}
    onshare={inviteSheet ? () => shareInvite('lid') : undefined}
    shareFailed={inviteSheet && copyStatus === 'failed'}
    onclose={() => { qrOpen = false; inviteSheet = false; }} />

  {#if ballot}
    <FindGameSheet
      open={findOpen}
      onclose={() => (findOpen = false)}
      games={availableGames}
      {seatCount}
      row={sheetRow}
      picking={isHost}
    />
  {/if}
  <RulesModal
    open={rulesOpen}
    gameId={rulesGameId}
    gameName={rulesGame?.name ?? ''}
    onclose={() => (rulesGameId = null)}
    houseRules={rulesGameId === selectedGame?.id ? houseRules : undefined}
    voted={!!rulesGameId && ballot?.myVote === rulesGameId}
    onvote={ballot && me && !isHost && rulesGame && (seatCount <= rulesGame.maxPlayers || ballot.myVote === rulesGameId)
      ? () => { if (rulesGameId) (findOpen ? suggestFromSheet : voteFor)(rulesGameId); rulesGameId = null; }
      : undefined}
    onplay={isHost && ballot && rulesGame && canPlay(rulesGame)
      ? () => { if (rulesGameId) playGame(rulesGameId); }
      : undefined}
  />
{/if}

<style>
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  /* Lid: full-bleed terracotta header, one per screen. */
  .lid {
    background: var(--color-terracotta);
    border-bottom: 3px solid var(--color-espresso);
  }

  .lid-inner {
    max-width: 480px;
    margin: 0 auto;
    /* Same side padding as .content, so the wordmark lines up with the cards. */
    padding: 12px 20px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .lid-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }

  /* Wordmark, code pill and Leave room share one line down to 320px: the
     wordmark and pill tighten first, then the wordmark keeps only its mark. */
  @media (max-width: 380px) {
    .lid-bar .wordmark {
      font-size: 1.0625rem;
    }

    .lid-bar .code-button {
      padding-inline: 0.5rem;
      letter-spacing: 0.06em;
    }
  }

  @media (max-width: 339px) {
    .lid-bar .wordmark-text {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
    }
  }

  .wordmark {
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1;
    letter-spacing: -0.02em;
    color: var(--color-cream);
    text-decoration: none;
    transition: color 0.2s ease;
    /* 44px hit area without a heavier lid: the text stays the same size. */
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
    min-height: 44px;
  }

  @media (hover: hover) {
    .wordmark:hover {
      color: var(--color-mustard-tint);
    }
  }

  .lid :global(:focus-visible) {
    outline-color: var(--color-cream);
  }

  /* The code pill (app.css) as a button: same face, a press and a hover. */
  .code-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    cursor: pointer;
    transition: background 0.15s ease-out, transform 0.1s ease-out;
  }

  @media (hover: hover) {
    .code-button:hover,
    .lid.wide .code-button:hover .code-letter {
      background: var(--color-mustard-tint);
    }

    @media (min-width: 900px) {
      .lid.wide .code-button:hover {
        background: transparent;
      }
    }
  }

  .code-button:active {
    transform: scale(0.97);
  }

  @media (prefers-reduced-motion: reduce) {
    .code-button {
      transition: none;
    }
  }

  .own-vote {
    margin-top: 4px;
  }

  .table-rules {
    display: none;
  }

  /* Contents */
  .content {
    max-width: 480px;
    margin: 0 auto;
    padding: 20px 20px 32px;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-height: calc(100vh - 230px);
  }

  .section-title {
    margin: 0 0 10px;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1.1;
    letter-spacing: -0.01em;
    color: var(--color-espresso);
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .count {
    font-family: var(--font-heading);
    font-size: 0.875rem;
    font-weight: 800;
    background: var(--color-espresso);
    color: var(--color-cream);
    border-radius: 999px;
    padding: 1px 9px;
    font-variant-numeric: tabular-nums;
  }

  /* Tonight's game: its colour is a band across the top holding the name, the
     rest is on paper. Under the terracotta lid a solid clay panel read as a
     second lid; a band keeps the game's colour without the weight. */
  .game-panel {
    background: var(--color-paper);
    color: var(--color-espresso);
    border: 2px solid var(--color-espresso);
    border-radius: 18px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .game-panel-band {
    background: var(--spine-bg);
    color: var(--spine-fg);
    border-bottom: 2px solid var(--color-espresso);
    padding: 10px 16px;
  }

  /* On paper the spine's text colour is ink, so the meta line and the pills
     (which read --spine-fg) follow without their own rules. */
  .game-panel-body {
    --spine-fg: var(--color-espresso);
    padding: 12px 16px 14px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }

  .game-panel-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .game-panel-name {
    margin: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1.1;
    letter-spacing: -0.01em;
  }

  .game-panel-meta {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--spine-fg);
  }

  /* On a reopened ballot the meta lines are sentences about what happens next. */
  .current-panel .game-panel-meta {
    font-size: 1rem;
    font-weight: 500;
    text-wrap: pretty;
  }

  .game-panel-desc,
  .game-panel-tagline {
    margin: 8px 0 0;
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.45;
    color: var(--spine-fg);
    text-wrap: pretty;
  }

  .game-panel-desc {
    display: none;
  }

  /* Tonight's game: name and what it is on top, its two pills on one row
     beneath, so the details never squeeze beside "Change game". */
  .confirmed-panel .game-panel-body {
    flex-direction: column;
    align-items: stretch;
  }

  .confirmed-panel .game-panel-actions {
    flex-wrap: wrap;
    gap: 8px;
  }

  .pill-help {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .game-panel :focus-visible {
    outline-color: currentColor;
  }

  .game-panel-actions {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .icon-btn.icon-on-spine {
    color: var(--spine-fg);
  }

  @media (hover: hover) {
    .icon-btn.icon-on-spine:hover {
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
  }

  .play-time {
    white-space: nowrap;
  }

  /* Ballot: each game is its shelf spine. Tap the box to vote for it. */
  .ballot-intro,
  .ballot-summary {
    margin: 0;
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.45;
    color: var(--color-ink-muted);
    text-wrap: pretty;
  }

  .ballot-summary {
    margin: 2px 0 12px;
    font-weight: 700;
    color: var(--color-espresso);
  }

  /* The host's pick, once there is one: the headline at every width, on its
     game's colour. What everyone else suggested is the quiet line under it. */
  .ballot-summary.pick-pin {
    margin-top: 8px;
    display: flex;
    align-items: center;
    min-height: 48px;
    box-sizing: border-box;
    padding: 8px 14px;
    border: 2px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--spine-bg);
    color: var(--spine-fg);
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    line-height: 1.25;
  }

  .ballot-summary.pick-pin:has(+ .ballot-aside) {
    margin-bottom: 6px;
  }

  .ballot-aside {
    margin: 0 0 12px;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--color-ink-muted);
    text-wrap: pretty;
  }

  /* Phone: the one leader, pinned above the list as a small spine in its own
     colour. It's a status, not a button, so nothing moves under a finger. */
  .ballot-summary .lead-swatch,
  .ballot-summary .lead-voters {
    display: none;
  }

  @media (max-width: 519px) {
    .ballot-summary.lead-pin {
      margin-top: 8px;
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 48px;
      box-sizing: border-box;
      padding: 6px 10px;
      border: 2px solid var(--color-espresso);
      border-radius: 14px;
      background: var(--color-paper);
    }

    .ballot-summary.lead-pin .lead-swatch {
      display: block;
    }

    .lead-pin .lead-text {
      flex: 1;
      min-width: 0;
    }

    .ballot-summary.lead-pin .lead-voters {
      display: inline-flex;
      flex-shrink: 0;
    }

    /* Already on paper here, so the tokens need no chip of their own. */
    .ballot-summary.lead-pin .lead-voters {
      background: none;
      border: 0;
      padding: 0 0 0 4px;
    }

    /* The one-line tagline instead of a description cut mid-sentence; the
       rules sheet has the rest. */
    .spine-row .row-desc {
      display: none;
    }

    .spine-row:not(.crowded) .row-tagline {
      display: block;
    }

    /* The meta chip always gets its own line. Left to wrap, it sat beside
       "Yahtzee" but under "Council Ledger", so the rows came out ragged. */
    .spine-row:not(.crowded) .row-head {
      row-gap: 0;
    }

    .spine-row:not(.crowded) .row-meta {
      order: 1;
      margin: 4px 0 2px;
    }

    .spine-row:not(.crowded) .row-head::after {
      content: '';
      flex-basis: 100%;
      height: 0;
    }
  }

  .picker-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* At rest a row is on paper with its game's colour as a spine swatch, so
     eight games don't shout at once. The host's pick is the one row in full
     colour: colour on the table means "this one". */
  .spine-row {
    position: relative;
    border-radius: 14px;
    color: var(--color-espresso);
  }

  .spine-row.picked {
    color: var(--spine-fg);
  }

  .row-swatch,
  .ballot-summary .lead-swatch {
    flex-shrink: 0;
    width: 18px;
    height: 28px;
    box-sizing: border-box;
    border: 2px solid var(--color-espresso);
    /* A game row in miniature: the 14px row radius scaled to an 18px swatch. */
    border-radius: 5px;
    background: var(--spine-bg);
  }

  .picked .row-swatch,
  .crowded .row-swatch {
    display: none;
  }

  .spine-face {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    box-sizing: border-box;
    margin: 0;
    padding: 8px 12px 10px 14px;
    border: 2.5px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--color-paper);
    color: inherit;
    font: inherit;
    text-align: left;
    transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease;
  }

  .spine-row.picked .spine-face {
    background: var(--spine-bg);
  }

  button.spine-face {
    cursor: pointer;
  }

  button.spine-face:active {
    transform: scale(0.99);
  }

  /* Keyboard focus floats clear of the box in clay, so it never reads as the
     "your vote" ring, which hugs the outline in ink. */
  button.spine-face:focus-visible {
    outline: 3px solid var(--color-terracotta-deep);
    outline-offset: 4px;
  }

  @media (hover: hover) {
    button.spine-face:hover {
      transform: translateY(-2px);
      box-shadow: 0 4px 16px rgba(59, 47, 47, 0.12);
    }
  }

  /* Your vote, and the host's pick, come off the shelf: a heavier ink edge.
     (A linen game's colour is close to paper, so the edge carries the pick.) */
  .spine-row.voted .spine-face,
  .spine-row.picked .spine-face {
    box-shadow: 0 0 0 2px var(--color-espresso);
  }

  @media (hover: hover) {
    .spine-row.voted button.spine-face:hover,
    .spine-row.picked button.spine-face:hover {
      box-shadow: 0 0 0 2px var(--color-espresso), 0 4px 16px rgba(59, 47, 47, 0.12);
    }
  }

  .row-head {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    /* Room for the "?" button in the corner. */
    padding-right: 36px;
    flex-wrap: wrap;
  }

  .row-name {
    min-width: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.3125rem;
    line-height: 1.1;
    letter-spacing: -0.015em;
  }

  .row-meta {
    flex-shrink: 0;
    font-size: 0.8125rem;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1.5px solid currentColor;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .row-desc {
    font-size: 1rem;
    font-weight: 500;
    line-height: 1.4;
    text-wrap: pretty;
    /* Two lines at most; the full rules are one tap away on "?". */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .row-tagline {
    display: none;
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-foot {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px 8px;
    min-height: 28px;
    margin-top: 4px;
  }

  .row-note {
    font-size: 0.8125rem;
    font-weight: 800;
  }

  /* The game the room already has, on a reopened ballot: a plain outline tag
     in the spine's own text colour, so it never competes with "Your vote". */
  .row-current {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1.5px solid currentColor;
    font-size: 0.8125rem;
    font-weight: 700;
    white-space: nowrap;
  }

  /* The host's pick on a guest's table: filled, the strongest tag there is. */
  .row-pick {
    background: var(--spine-solid-bg);
    color: var(--spine-solid-fg);
    border-color: var(--color-espresso);
    font-weight: 800;
  }

  .row-votes {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .your-vote {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 10px 0 7px;
    border-radius: 999px;
    border: 1.5px solid var(--color-espresso);
    background: var(--color-cream);
    color: var(--color-espresso);
    font-size: 0.8125rem;
    font-weight: 700;
    white-space: nowrap;
  }

  /* Voters sit on a paper chip, each an ink-ringed seat-coloured coin, so a
     mustard voter stays visible on the mustard spine (felt on felt, and so
     on) and every initial reads the same on any row. */
  .voters {
    display: inline-flex;
    align-items: center;
    height: 28px;
    box-sizing: border-box;
    padding: 0 1px 0 5px;
    border: 1.5px solid var(--color-espresso);
    border-radius: 999px;
    background: var(--color-paper);
  }

  .voter {
    width: 22px;
    height: 22px;
    margin-left: -4px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px solid var(--color-espresso);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 0.8125rem;
    color: var(--color-cream);
    animation: vote-land 0.32s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  @keyframes vote-land {
    from { transform: scale(0.3); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .voter { animation: none; }
    .spine-face { transition: none; }
  }

  .spine-row .row-help {
    position: absolute;
    top: 3px;
    right: 3px;
    color: inherit;
  }

  @media (hover: hover) {
    .spine-row .row-help:hover {
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
  }

  .spine-row.picked:not(.spine-mustard):not(.spine-linen) .row-help:focus-visible {
    outline-color: var(--color-cream);
  }

  /* The rest of the shelf: one dashed, private way in, under the table. */
  .find-more {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 56px;
    margin-top: 12px;
    padding: 0 16px;
    box-sizing: border-box;
    border: 2.5px dashed var(--color-espresso);
    border-radius: 14px;
    background: var(--color-linen);
    color: var(--color-espresso);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 0.2s ease, transform 0.1s ease;
  }

  .find-label {
    font-family: var(--font-heading);
    font-weight: 800;
    font-size: 1.0625rem;
  }

  .find-count {
    margin-left: auto;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-ink-muted);
    font-variant-numeric: tabular-nums;
  }

  .find-more:active {
    transform: scale(0.99);
  }

  .find-more:focus-visible {
    outline: 3px solid var(--color-terracotta-deep);
    outline-offset: 4px;
  }

  @media (hover: hover) {
    .find-more:hover {
      background: var(--color-mustard-tint);
    }
  }

  .spine-row.crowded {
    --spine-fg: var(--color-espresso);
  }

  /* One line each: name, why not, and any votes left on it. */
  .crowded .spine-face {
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    column-gap: 10px;
    min-height: 52px;
    background: var(--color-linen);
    border-style: dashed;
    border-width: 2px;
    padding: 6px 48px 6px 14px;
  }

  .crowded .row-head {
    padding-right: 0;
  }

  .crowded .row-name {
    font-size: 1.0625rem;
  }

  .crowded .row-meta,
  .crowded .row-desc {
    display: none;
  }

  .crowded .row-foot {
    flex: 1;
    margin-top: 0;
  }

  .crowded .row-note {
    color: var(--color-ink-muted);
    font-weight: 700;
  }

  .crowded .row-help {
    top: 4px;
  }

  /* The host's one Play button rides the bottom of the screen while voting. */
  .play-bar {
    position: sticky;
    bottom: 0;
    z-index: 1;
    margin: 16px -20px 0;
    padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
    background: var(--color-cream);
    box-shadow: 0 -6px 16px rgba(59, 47, 47, 0.1);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .play-bar > .btn {
    width: 100%;
  }

  /* Phone: a strip of who's here above the ballot. */
  .strip-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    box-sizing: border-box;
    padding: 6px 6px 6px 12px;
    border: 2px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--color-paper);
  }

  .strip-avatars {
    list-style: none;
    margin: 0;
    padding: 0 0 0 8px;
    display: flex;
    flex-shrink: 0;
  }

  .avatar.strip-more {
    background: var(--color-linen);
    color: var(--color-espresso);
    font-size: 0.8125rem;
    letter-spacing: -0.02em;
  }

  .avatar.strip-avatar {
    position: relative;
    width: 32px;
    height: 32px;
    margin-left: -8px;
    box-sizing: border-box;
    border: 2px solid var(--color-paper);
    font-size: 1rem;
  }

  /* Ready while the ballot is reopened: a small felt check on the avatar. */
  /* Bottom-left: the next avatar overlaps this one's right edge, and later
     avatars paint on top, so a check on the right would be hidden. */
  .strip-ready {
    position: absolute;
    left: -4px;
    bottom: -3px;
    width: 15px;
    height: 15px;
    box-sizing: border-box;
    border-radius: 50%;
    border: 1.5px solid var(--color-paper);
    background: var(--color-forest-deep);
    color: var(--color-cream);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .strip-count {
    margin: 0 auto 0 0;
    font-family: var(--font-heading);
    font-weight: 800;
    font-size: 1rem;
    white-space: nowrap;
    color: var(--color-espresso);
  }

  .strip-names {
    min-width: 0;
    white-space: normal;
    line-height: 1.2;
    text-wrap: balance;
  }

  .table-strip .seat-reason {
    margin-top: 6px;
  }

  .table-strip .action-error {
    margin-top: 6px;
  }

  .waiting-game {
    margin: 0;
    padding: 16px;
    border: 2px dashed var(--color-espresso);
    border-radius: 18px;
    background: var(--color-linen);
    text-align: center;
    font-size: 1rem;
    font-weight: 600;
    color: var(--color-ink-muted);
  }

  /* Players */
  .player-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .player {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    box-sizing: border-box;
    padding: 8px 12px 8px 8px;
    border: 2px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--color-paper);
    color: var(--color-espresso);
  }

  .player.bot,
  .player.open-seat {
    border-style: dashed;
    background: var(--color-linen);
    padding-right: 4px;
  }

  .player.open-seat {
    padding-right: 6px;
  }

  .open-seat .player-name {
    color: var(--color-ink-muted);
  }

  /* An empty chair: a dashed ring with the seat number. */
  .avatar.seat-open {
    border: 2px dashed var(--color-espresso);
    box-sizing: border-box;
    color: var(--color-ink-muted);
    font-size: 1rem;
    font-variant-numeric: tabular-nums;
  }

  /* One quiet line under the list: room left, and the host's Add bot. */
  .seat-line {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-left: 8px;
  }

  .seat-line p,
  .seat-reason {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-ink-muted);
    text-wrap: pretty;
  }

  .seat-reason {
    margin-top: 6px;
    padding-left: 8px;
  }

  .players .action-error {
    margin-top: 8px;
  }

  .avatar {
    flex-shrink: 0;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    color: var(--color-cream);
  }

  .seat-clay { background: var(--color-terracotta-deep); }
  .seat-felt { background: var(--color-forest-deep); }
  .seat-mustard { background: var(--color-mustard); color: var(--color-espresso); }
  .seat-ink { background: var(--color-espresso); }

  /* Name and roles are flex items: roles wrap under the name as one unit,
     with no dangling separator at the start of the line. */
  .player-name {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: 8px;
    font-family: var(--font-heading);
    font-weight: 800;
    font-size: 1.0625rem;
  }

  /* Long names (up to 20 characters) end in an ellipsis rather than clip or
     wrap mid-word; the full name is in the title and the accessible text. */
  /* A long name wraps rather than losing its end ("Grandma Ru…"). */
  .name-text {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .roles {
    white-space: nowrap;
  }

  .roles:empty {
    display: none;
  }

  .role {
    font-family: var(--font-body);
    font-weight: 600;
    font-size: 0.875rem;
    color: var(--color-ink-muted);
  }

  .role + .role::before {
    content: ' · ';
  }

  .status {
    flex-shrink: 0;
    font-size: 0.875rem;
    font-weight: 700;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1.5px solid var(--color-espresso);
    color: var(--color-espresso);
  }

  /* Waiting is a fact, not a control: plain Faded Ink, no outline. */
  .status-wait {
    flex-shrink: 0;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-ink-muted);
  }

  .status.is-ready {
    background: var(--color-forest-deep);
    border-color: var(--color-forest-deep);
    color: var(--color-cream);
  }

  /* Icon buttons (help, remove bot): 44px target */
  .icon-btn {
    flex-shrink: 0;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--color-espresso);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    cursor: pointer;
    transition: background 0.2s ease;
  }

  @media (hover: hover) {
    .icon-btn:hover {
      background: rgba(59, 47, 47, 0.08);
    }
  }

  /* Actions */
  .actions {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /* A box that holds content gets the full ink outline (Ink Outline Rule). */
  .house-rules {
    min-width: 0;
    margin: 0;
    padding: 12px 16px 14px;
    border: 2px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--color-paper);
  }

  .house-rules legend {
    padding: 0 6px;
    margin-left: -6px;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
  }

  .house-rule {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 12px;
    margin: 0;
    font-weight: 700;
  }

  /* Same select as the /games sort: ink outline, field radius, drawn chevron. */
  .house-rule select {
    max-width: 100%;
    min-height: 44px;
    padding: 0 36px 0 14px;
    border: 2px solid var(--color-espresso);
    border-radius: 12px;
    background: var(--color-paper)
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%233B2F2F' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")
      no-repeat right 12px center;
    appearance: none;
    color: var(--color-espresso);
    font-family: var(--font-body);
    font-weight: 700;
    font-size: 1rem;
    cursor: pointer;
  }

  .house-rule select:focus-visible {
    outline: 3px solid var(--color-terracotta-deep);
    outline-offset: 2px;
  }

  .house-rule select:disabled {
    border-style: dashed;
    color: var(--color-ink-muted);
    cursor: not-allowed;
  }

  .house-rule-description {
    margin: 6px 0 0;
    font-size: 0.875rem;
  }

  .btn {
    height: 56px;
    border-radius: 999px;
    border: 2px solid var(--color-espresso);
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.1875rem;
    letter-spacing: 0.02em;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    transition: background 0.2s ease, border-color 0.2s ease, transform 0.1s ease;
  }

  .btn-primary {
    background: var(--color-espresso);
    color: var(--color-cream);
    text-transform: uppercase;
  }

  @media (hover: hover) {
    .btn-primary:hover:not(:disabled) {
      background: #2E2727;
    }
  }

  .btn-accent {
    height: 52px;
    padding: 0 28px;
    background: var(--color-terracotta-deep);
    border-color: var(--color-terracotta-deep);
    color: var(--color-cream);
    font-size: 1.0625rem;
    letter-spacing: 0;
  }

  @media (hover: hover) {
    .btn-accent:hover {
      background: var(--color-terracotta-press);
      border-color: var(--color-terracotta-press);
    }
  }

  .btn:active:not(:disabled),
  .pill:active:not(:disabled) {
    transform: scale(0.98);
  }

  /* Disabled reads as "not yet", not as broken: dashed outline, Faded Ink. */
  .btn:disabled,
  .pill:disabled {
    background: var(--color-linen);
    border-style: dashed;
    color: var(--color-ink-muted);
    cursor: not-allowed;
  }

  .pill {
    height: 46px;
    padding: 0 18px;
    border-radius: 999px;
    border: 2px solid var(--color-espresso);
    background: transparent;
    color: var(--color-espresso);
    font-family: var(--font-body);
    font-weight: 700;
    font-size: 1rem;
    cursor: pointer;
    transition: background 0.2s ease, transform 0.1s ease;
  }

  @media (hover: hover) {
    .pill:where(:hover:not(:disabled)) {
      background: rgba(59, 47, 47, 0.06);
    }
  }

  .pill-wide {
    width: 100%;
  }

  /* Add bot inside a seat row or the seat line: a 44px target, row-sized type. */
  .pill-row {
    flex-shrink: 0;
    height: 44px;
    padding: 0 16px;
    font-size: 0.875rem;
  }

  .pill-on-spine {
    min-height: 44px;
    height: auto;
    padding: 0 14px;
    flex-shrink: 0;
    white-space: nowrap;
    border-color: var(--spine-fg);
    color: var(--spine-fg);
    font-size: 0.8125rem;
  }

  .current-panel .pill-on-spine {
    max-width: 50%;
    white-space: normal;
    text-wrap: balance;
  }

  .pill-on-spine:disabled {
    background: transparent;
    opacity: 0.7;
  }

  @media (hover: hover) {
    .pill-on-spine:where(:hover:not(:disabled)) {
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
  }

  /* The guest's Ready, pressed: settled into felt with a drawn check, in
     sentence case (READY, unpressed, is the shout). */
  .ready-toggle {
    gap: 8px;
  }

  .ready-toggle.is-ready {
    background: var(--color-forest-deep);
    border-color: var(--color-espresso);
    color: var(--color-cream);
    font-weight: 800;
    letter-spacing: 0;
  }

  @media (hover: hover) {
    .ready-toggle.is-ready:hover:not(:disabled) {
      background: #264A33;
    }
  }

  .ready-undo {
    margin-top: -4px;
  }

  /* A lone host's invite: the shouted share button with the QR pill beside
     it (below it when the row is too narrow for both). */
  .invite-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* Side by side when both fit, the shout taking the room; otherwise each
     fills its own row. */
  /* The shout takes its own row; QR (and the shared screen) share the next
     one when they fit, and stack on a phone. */
  .invite-actions .invite-main {
    flex: 1 1 100%;
    padding: 0 16px;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
  }

  @media (max-width: 519px) {
    .invite-actions .invite-qr {
      flex-basis: 100%;
    }
  }

  .invite-actions .invite-qr {
    flex: 1 0 auto;
    height: 56px;
    padding: 0 16px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    white-space: nowrap;
  }

  .shared-screen {
    text-decoration: none;
  }

  /* The host's way past a forgotten Ready: quiet, under the line that names who. */
  .start-anyway {
    align-self: center;
  }

  /* The line that says what the table is waiting on is the one the person
     holding the phone most needs, so it reads at body size in ink. */
  .hint {
    margin: 0;
    text-align: center;
    text-wrap: balance;
    font-size: 1rem;
    font-weight: 600;
    line-height: 1.45;
    color: var(--color-espresso);
  }

  .hint.ready-undo {
    font-size: 0.875rem;
    color: var(--color-ink-muted);
  }

  /* The finish line: a quiet felt check above START, not a second shout. */
  .all-ready {
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-family: var(--font-heading);
    font-weight: 800;
    font-size: 1rem;
    color: var(--color-espresso);
  }

  .all-ready-check {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--color-forest-deep);
    color: var(--color-cream);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .action-error {
    margin: 0;
    text-align: center;
    text-wrap: balance;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-danger);
  }

  .starting {
    margin: 0;
    padding: 12px 16px;
    border: 2px solid var(--color-espresso);
    border-radius: 14px;
    background: var(--color-mustard-tint);
    text-align: center;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.0625rem;
    color: var(--color-espresso);
  }

  /* Actions sit in the thumb zone on phones; on a laptop they follow the list. */
  @media (min-width: 720px) {
    .content {
      min-height: 0;
    }

    .actions {
      margin-top: 8px;
    }
  }

  /* While voting: phone keeps the strip on top and the full list (with
     remove-bot) below the ballot, so Add bot lives only in the strip. */
  @media (max-width: 899px) {
    .content.voting .voting-bots {
      display: none;
    }
  }

  /* Desktop: the ballot and a side column with the full player list. */
  @media (min-width: 900px) {
    .content.voting {
      max-width: 920px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      grid-template-areas: 'ballot players' 'actions players';
      align-items: start;
      column-gap: 32px;
      row-gap: 20px;
    }

    .content.voting .table-strip {
      display: none;
    }

    /* The lid lines up with the wider page. With room to spare, the code
       becomes its signature letter tiles, big enough to read out on a call. */
    .lid.wide .lid-inner {
      max-width: 920px;
    }

    .lid.wide .code-button {
      padding: 0;
      gap: 10px;
      border: none;
      background: transparent;
      color: var(--color-cream);
      letter-spacing: 0;
    }

    .lid.wide .code-letters {
      display: inline-flex;
      gap: 6px;
    }

    .lid.wide .code-letter {
      width: 44px;
      height: 50px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 2px solid var(--color-espresso);
      border-radius: 10px;
      background: var(--color-mustard);
      color: var(--color-espresso);
      font-size: 1.75rem;
      font-variant-numeric: tabular-nums;
      transition: background 0.15s ease-out;
    }

    /* Wide enough to cover a voted row's heavier edge as it scrolls under. */
    .content.voting .play-bar {
      margin: 16px -6px 0;
      padding: 12px 6px 16px;
    }

    .content.voting .picker {
      grid-area: ballot;
    }

    /* A reopened ballot keeps the current game on top of the ballot column. */
    .content.voting.reopened {
      grid-template-areas: 'current players' 'ballot players' 'actions players';
    }

    .content.voting .current-panel {
      grid-area: current;
    }

    .content.voting .players {
      grid-area: players;
      position: sticky;
      top: 20px;
    }

    .content.voting .actions {
      grid-area: actions;
      margin-top: 0;
    }

    .content.voting .actions:empty {
      display: none;
    }

    /* A confirmed game keeps the same two columns, so the page doesn't snap
       from 920px to a phone column when PLAY is pressed: tonight's game and
       START on the left, the table on the right. */
    .content.confirmed {
      max-width: 920px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      grid-template-areas: 'panel players' 'actions players' 'rules players';
      grid-template-rows: auto auto 1fr;
      align-items: start;
      column-gap: 32px;
      row-gap: 20px;
    }

    .content.confirmed .game-panel {
      grid-area: panel;
    }

    .content.confirmed .game-panel-band {
      padding: 14px 20px;
    }

    .content.confirmed .game-panel-body {
      align-items: flex-start;
      padding: 14px 20px 20px;
    }

    /* The rules are already open beside the table, so no pill for them. */
    .content.confirmed .pill-help {
      display: none;
    }

    .content.confirmed .game-panel-name {
      font-size: 1.875rem;
    }

    .content.confirmed .game-panel-desc {
      display: block;
      max-width: 44ch;
    }

    .content.confirmed .game-panel-tagline {
      display: none;
    }

    .content.confirmed .players {
      grid-area: players;
    }

    .content.confirmed .table-rules {
      grid-area: rules;
      display: block;
      padding: 20px 22px 22px;
      border: 2px solid var(--color-espresso);
      border-radius: 18px;
      background: var(--color-paper);
    }

    .table-rules .section-title {
      margin-bottom: 12px;
    }

    .content.confirmed .actions {
      grid-area: actions;
      margin-top: 0;
    }
  }

  /* Not found */
  .not-found {
    align-items: flex-start;
    gap: 12px;
    padding-top: 32px;
    min-height: 0;
  }

  .not-found-title {
    margin: 0;
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.5rem;
    line-height: 1.15;
    color: var(--color-espresso);
  }

  .not-found-body {
    margin: 0 0 8px;
    font-size: 1rem;
    line-height: 1.45;
    color: var(--color-ink-muted);
  }

  .retry-form {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 0.8125rem;
    font-weight: 700;
    color: var(--color-espresso);
  }

  /* The same butter code field as the home page's join form. */
  .input-code {
    width: 100%;
    height: 56px;
    box-sizing: border-box;
    padding: 0 14px 0 calc(14px + 0.32em);
    border: 2px solid var(--color-espresso);
    border-radius: 12px;
    background: var(--color-mustard-tint);
    color: var(--color-espresso);
    font-family: var(--font-heading);
    font-weight: 900;
    font-size: 1.625rem;
    letter-spacing: 0.32em;
    text-transform: uppercase;
    text-align: center;
  }

  .input-code::placeholder {
    color: var(--color-ink-muted);
  }

  .input-code[aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  .retry-error {
    text-align: left;
  }

  .home-link {
    align-self: center;
    display: inline-flex;
    align-items: center;
    gap: 0.3em;
    min-height: 44px;
    font-weight: 700;
    color: var(--color-espresso);
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 4px;
  }
</style>
