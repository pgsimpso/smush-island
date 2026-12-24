import { DIY_RECIPES, DIY_RECIPES_BY_ID, STARTER_RECIPE_IDS, type DiyRecipeDef } from '../data/recipes';
import type { SeasonKind, ToolId, ToolTier } from '../data/types';
import { hashString } from './clock';
import { addItemToInventory, getItemCount, removeItemFromInventory } from './economy';
import type { GameEvent, GameState } from './worldMap';

export interface ToolDurabilityEntry {
  tier: ToolTier;
  durability: number;
  maxDurability: number;
}

export type ToolStatusMap = Record<ToolId, ToolDurabilityEntry>;

export const TOOL_TIER_RANK: Record<ToolTier, number> = { flimsy: 0, standard: 1, gold: 2 };

export const TOOL_TIER_SPECS: Record<ToolTier, { label: string; maxDurability: number; speedMult: number; reachBonus: number; badge: string }> = {
  flimsy: { label: 'Flimsy', maxDurability: 28, speedMult: 0.94, reachBonus: 0, badge: '🪵' },
  standard: { label: 'Standard', maxDurability: 75, speedMult: 1.0, reachBonus: 0.14, badge: '⚙️' },
  gold: { label: 'Gold', maxDurability: 190, speedMult: 1.22, reachBonus: 0.28, badge: '✨' }
};

export const FLIMSY_TOOL_BUY_PRICE = 180;

export function createInitialToolStatus(): ToolStatusMap {
  const mk = (tier: ToolTier): ToolDurabilityEntry => ({
    tier,
    durability: TOOL_TIER_SPECS[tier].maxDurability,
    maxDurability: TOOL_TIER_SPECS[tier].maxDurability
  });
  return {
    fishing_rod: mk('standard'),
    critter_net: mk('standard'),
    shovel: mk('standard'),
    axe: mk('standard'),
    watering_can: mk('standard')
  };
}

export function sanitizeToolStatus(raw: unknown): ToolStatusMap {
  const base = createInitialToolStatus();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const validTiers: readonly ToolTier[] = ['flimsy', 'standard', 'gold'];
  for (const id of Object.keys(base) as ToolId[]) {
    const entry = r[id];
    if (!entry || typeof entry !== 'object') continue;
    const o = entry as Record<string, unknown>;
    const tier: ToolTier = typeof o.tier === 'string' && validTiers.includes(o.tier as ToolTier) ? (o.tier as ToolTier) : 'standard';
    const maxDur = TOOL_TIER_SPECS[tier].maxDurability;
    const dur = typeof o.durability === 'number' && Number.isFinite(o.durability) ? Math.max(0, Math.min(maxDur, Math.floor(o.durability))) : maxDur;
    base[id] = { tier, durability: dur, maxDurability: maxDur };
  }
  return base;
}

/**
 * Consumes 1 durability on successful tool use (fish catch, bug catch, dig, chop/mine, flower water).
 * Zero-fail-state design: if a Standard/Gold tool breaks, it poofs playfully and gracefully drops
 * down to a fresh Flimsy backup (or lets Pip craft/buy a quick replacement) so play NEVER halts!
 */
export function consumeToolDurability(
  toolStatus: ToolStatusMap,
  toolId: ToolId,
  events?: GameEvent[],
  burstPos?: { x: number; y: number; z: number }
): { broke: boolean; remaining: number; tier: ToolTier } {
  const entry = toolStatus[toolId];
  if (!entry) return { broke: false, remaining: 10, tier: 'flimsy' };
  entry.durability = Math.max(0, entry.durability - 1);
  if (entry.durability > 0) {
    if (entry.durability === 5) {
      events?.push({ type: 'toast', message: `⚠️ ${TOOL_TIER_SPECS[entry.tier].label} ${toolId.replace('_', ' ')} is getting worn (5 uses left)!`, tone: 'warn' });
    }
    return { broke: false, remaining: entry.durability, tier: entry.tier };
  }

  // Tool broke! Emit playful wool-poof feedback and reset safely to a Flimsy backup so player is NEVER stuck!
  if (burstPos) {
    events?.push({ type: 'burst', kind: 'dust', x: burstPos.x, y: burstPos.y + 0.5, z: burstPos.z, color: '#f5e1b8' });
  }
  events?.push(
    { type: 'sfx', name: 'puzzle_fail' },
    { type: 'toast', message: `💨 Your ${TOOL_TIER_SPECS[entry.tier].label} tool wore out! Switched to a Flimsy spare — craft a fresh upgrade at any DIY Workbench!`, tone: 'warn' }
  );
  const fallbackMax = TOOL_TIER_SPECS.flimsy.maxDurability;
  entry.tier = 'flimsy';
  entry.maxDurability = fallbackMax;
  entry.durability = fallbackMax;
  return { broke: true, remaining: entry.durability, tier: entry.tier };
}

export function canCraftRecipe(
  state: Pick<GameState, 'inventory' | 'learnedRecipes'> & { toolStatus?: ToolStatusMap },
  recipeId: string
): { ok: boolean; reason?: string; def?: DiyRecipeDef } {
  const def = DIY_RECIPES_BY_ID[recipeId];
  if (!def) return { ok: false, reason: 'Unknown DIY recipe.' };
  if (!state.learnedRecipes.includes(recipeId)) return { ok: false, reason: 'Recipe not learned yet.' };
  if (def.toolUpgrade && state.toolStatus) {
    const cur = state.toolStatus[def.toolUpgrade.toolId];
    if (cur && TOOL_TIER_RANK[cur.tier] > TOOL_TIER_RANK[def.toolUpgrade.tier]) {
      return {
        ok: false,
        reason: `Already equipped with a better ${TOOL_TIER_SPECS[cur.tier].label} tool!`,
        def
      };
    }
  }
  for (const ing of def.ingredients) {
    if (getItemCount(state, ing.itemId) < ing.qty) {
      return { ok: false, reason: `Need ${ing.qty}× ${ing.itemId.replaceAll('_', ' ')}.`, def };
    }
  }
  return { ok: true, def };
}

export function craftDiyRecipe(
  state: GameState,
  recipeId: string,
  events?: GameEvent[],
  origin?: { x: number; y: number; z: number }
): { ok: boolean; reason?: string; recipe?: DiyRecipeDef } {
  const chk = canCraftRecipe(state, recipeId);
  if (!chk.ok || !chk.def) return { ok: false, reason: chk.reason };
  const def = chk.def;
  for (const ing of def.ingredients) {
    removeItemFromInventory(state, ing.itemId, ing.qty);
  }

  if (def.toolUpgrade) {
    const { toolId, tier } = def.toolUpgrade;
    const maxDur = TOOL_TIER_SPECS[tier].maxDurability;
    state.toolStatus[toolId] = { tier, durability: maxDur, maxDurability: maxDur };
    events?.push(
      { type: 'sfx', name: 'fanfare' },
      { type: 'toast', message: `🛠️ Crafted ${def.name} (${maxDur} uses)!`, tone: 'success' }
    );
  } else if (def.outputItemId) {
    addItemToInventory(state, def.outputItemId, def.outputQty);
    events?.push(
      { type: 'sfx', name: 'fanfare' },
      { type: 'item_gained', itemId: def.outputItemId, qty: def.outputQty, ...origin },
      { type: 'toast', message: `🛠️ Crafted ${def.name}!`, tone: 'success' }
    );
  }
  return { ok: true, recipe: def };
}

export function learnRecipe(state: Pick<GameState, 'learnedRecipes'>, recipeId: string, events?: GameEvent[]): boolean {
  const def = DIY_RECIPES_BY_ID[recipeId];
  if (!def) return false;
  if (state.learnedRecipes.includes(recipeId)) {
    events?.push({ type: 'toast', message: `📜 Already know "${def.name}" — tucked a spare note away!`, tone: 'info' });
    return false;
  }
  state.learnedRecipes.push(recipeId);
  events?.push(
    { type: 'sfx', name: 'fanfare' },
    { type: 'toast', message: `📜 Learned DIY Recipe: ${def.name}!`, tone: 'success' }
  );
  return true;
}

export function pickBottleRecipeForDay(dayKey: string, season: SeasonKind, learned: readonly string[]): string {
  const unlearned = DIY_RECIPES.filter((r) => !learned.includes(r.id) && (!r.season || r.season === season));
  const pool = unlearned.length > 0 ? unlearned : DIY_RECIPES.filter((r) => !r.starter);
  return pool[hashString(`bottle_recipe_${dayKey}`) % pool.length]?.id ?? STARTER_RECIPE_IDS[0];
}
