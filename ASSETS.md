# Smush Island — 3D Visual Upgrade & Asset Handoff Guide (`ASSETS.md`)

This document specifies every 3D asset slot used by **Smush Island** so artists can drop Blender-exported `.glb` files into `public/assets/models/` and upgrade the procedural programmer art **without changing any gameplay code**.

---

## 1. Mandatory 3D Asset Conventions

Every `.glb` model MUST follow these exact Blender export conventions:

| Convention | Requirement |
| --- | --- |
| **Scale** | `1 unit = 1 meter` (`1 island tile = 1 × 1 unit`) |
| **Up Axis** | **Y-up** (standard glTF 2.0 export from Blender with `+Y Up` enabled) |
| **Forward Direction** | **`+Z`** (character noses/snouts, shopfronts, and furniture fronts face `+Z`) |
| **Pivot / Origin** | **Bottom-center pivot (`y = 0` at ground level)** centered horizontally over the tile footprint |
| **Materials** | Matte / cozy stylized PBR (`roughness ~0.75–0.92`, low metalness, soft readable palette) |
| **Format** | Binary glTF 2.0 (`.glb`), single merged or cleanly parented hierarchy |

### Expected Character Animation Clip Names

Rigged character `.glb` files (breeds and villagers) should export NLA animation clips using these exact lowercase names so `src/render/AssetManager.ts` binds them automatically via `THREE.AnimationMixer`:

- `idle` — Gentle breathing, subtle tail wag, occasional ear twitch (looping)
- `walk` — Bouncy cozy trot/waddle synchronized with island movement (looping)
- `happy_wiggle` — Joyful celebratory wiggle on catching critters, donating, or greeting (one-shot / looping)
- `interact` — Tool swing, head nod, or paw-wave gesture (one-shot)

---

## 2. How to Swap In Blender `.glb` Assets

1. Export your `.glb` to the exact path listed in the tables below (under `public/assets/models/...`).
2. Add the runtime path (starting with `/assets/models/...`) to the `"models"` array in `public/assets/models/manifest.json`:

```json
{
  "models": [
    "/assets/models/villagers/brussels_griffon_curator.glb",
    "/assets/models/furniture/pug_plushie.glb"
  ]
}
```

3. Reload the app. `AssetManager` automatically loads every listed `.glb` via Three.js `GLTFLoader`, enforces bottom-center pivot alignment, binds animation clips (`idle`, `walk`, `happy_wiggle`, `interact`), and seamlessly falls back to procedural primitives for any unlisted asset.

---

## 3. Smush-Faced Dog Breeds (`src/data/breeds.ts`) — 10 Breeds

Used when the player switches breeds or as base templates for custom residents.

| Asset ID | Expected `.glb` Path | Tile Footprint | Target Height | Breed & Style Notes |
| --- | --- | --- | --- | --- |
| `pug` | `public/assets/models/breeds/pug.glb` | `1×1` | `0.85m` | Chubby barrel body, small dark folded button ears, black flat snout with forehead wrinkle ridges, tight curled donut tail. |
| `english_bulldog` | `public/assets/models/breeds/english_bulldog.glb` | `1×1` | `0.88m` | Ultra-wide low-slung chest, heavy drooping jowls, small folded rose ears, broad flat snout with underbite lip, tiny stubby tail. |
| `french_bulldog` | `public/assets/models/breeds/french_bulldog.glb` | `1×1` | `0.84m` | Oversized rounded upright bat ears, square compact frame, flat expressive muzzle, very tiny stub tail. |
| `boston_terrier` | `public/assets/models/breeds/boston_terrier.glb` | `1×1` | `0.88m` | Crisp black-and-white tuxedo chest, white vertical forehead blaze, sleek pointed upright ears, short square muzzle, big round eyes. |
| `brussels_griffon` | `public/assets/models/breeds/brussels_griffon.glb` | `1×1` | `0.82m` | Pronounced scruffy chin beard, bushy eyebrows, cheek whiskers, compact wiry body, semi-folded perky ears. |
| `shih_tzu` | `public/assets/models/breeds/shih_tzu.glb` | `1×1` | `0.82m` | Signature fluffy tied topknot puff on crown, long rounded floppy ears, fluffy mustache cheeks, curved plume tail over back. |
| `pekingese` | `public/assets/models/breeds/pekingese.glb` | `1×1` | `0.78m` | Thick round fluffy lion-mane collar around neck/shoulders, low wide body, dark flat face, heavily feathered floppy ears and curled tail. |
| `boxer` | `public/assets/models/breeds/boxer.glb` | `1×1` | `1.04m` | Taller athletic square-chested build, deep boxy dark muzzle with white chest flash, floppy V-ears, perky docked tail. |
| `japanese_chin` | `public/assets/models/breeds/japanese_chin.glb` | `1×1` | `0.78m` | Dainty porcelain-white body with bold dark ear/eye patches, wide silky feathered ears, fluffy neck ruff, high arched plume tail. |
| `affenpinscher` | `public/assets/models/breeds/affenpinscher.glb` | `1×1` | `0.80m` | Monkey-like round dark face framed by shaggy eyebrows, wispy chin beard, rough neck collar, small perky ears, compact wiry torso. |

---

## 4. Island Characters & Villagers (`src/data/villagers.ts`) — 7 Characters

| Asset ID | Expected `.glb` Path | Tile Footprint | Animations | Breed & Character Style Notes |
| --- | --- | --- | --- | --- |
| `player` | `public/assets/models/villagers/player_pug.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Default player Pug (Classic Fawn); swaps to `/assets/models/breeds/<breedId>.glb` when player switches breed. |
| `shopkeeper_barnaby` | `public/assets/models/villagers/boston_terrier_shopkeeper.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Dapper tuxedo Boston Terrier wearing an emerald merchant vest and crimson bow tie outside Smush Mart. |
| `curator_rufus` | `public/assets/models/villagers/brussels_griffon_curator.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Scruffy-bearded red Brussels Griffon wearing oversized brass-rimmed spectacles at the Museum Drop-Off. |
| `villager_winston` | `public/assets/models/villagers/english_bulldog_villager.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Chunky fawn-and-white English Bulldog wearing a cozy knit scarf. |
| `villager_fifi` | `public/assets/models/villagers/french_bulldog_villager.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Cream French Bulldog with tall bat ears and a bright coral ribbon bow. |
| `villager_mochi` | `public/assets/models/villagers/shih_tzu_villager.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Fluffy golden-white Shih Tzu with a blossom tucked into her bouncy topknot. |
| `villager_rocky` | `public/assets/models/villagers/boxer_villager.glb` | `1×1` | `idle`, `walk`, `happy_wiggle`, `interact` | Athletic flashy-fawn Boxer wearing a sporty crimson sweatband. |

---

## 5. Smush-Faced Dog Critters & Fossils (`src/data/critters.ts`) — 12 Collectibles

| Asset ID | Category | Expected `.glb` Path | Tile Footprint | Smush-Faced Style Notes |
| --- | --- | --- | --- | --- |
| `pug_fish` | Water | `public/assets/models/critters/pug_fish.glb` | `1×1` | Chubby round fawn fish body, flat dark pug snout with tiny wrinkles, curled caudal fin. |
| `bulldog_seal` | Water | `public/assets/models/critters/bulldog_seal.glb` | `1×1` | Wide fawn-and-white seal silhouette with chunky bulldog cheeks, underbite chin, and flippers. |
| `tuxedo_boston_otter` | Water | `public/assets/models/critters/tuxedo_boston_otter.glb` | `1×1` | Sleek black otter with white tuxedo chest, pointed ears, and a flat terrier nose. |
| `puffer_pekingese` | Water | `public/assets/models/critters/puffer_pekingese.glb` | `1×1` | Round puffed golden sphere with ruffled mane spikes, tiny fins, and a flat dark Pekingese mask. |
| `teacup_bumble_pug` | Land/Air | `public/assets/models/critters/teacup_bumble_pug.glb` | `1×1` | Chubby yellow-and-black striped pug-shaped bumblebee with tiny translucent flutter wings and black muzzle. |
| `bat_eared_frenchie_moth` | Land/Air | `public/assets/models/critters/bat_eared_frenchie_moth.glb` | `1×1` | Plush moth body with cream French Bulldog face, upright bat ears, and wide lilac-spotted wings. |
| `bearded_griffon_caterpillar` | Land/Air | `public/assets/models/critters/bearded_griffon_caterpillar.glb` | `1×1` | Four rounded caterpillar segments led by a scruffy bearded Brussels Griffon head. |
| `roly_poly_bulldog_beetle` | Land/Air | `public/assets/models/critters/roly_poly_bulldog_beetle.glb` | `1×1` | Glossy domed beetle carapace with broad bulldog jowl plates and tiny curved mandibles. |
| `ancient_smush_skull` | Fossil | `public/assets/models/critters/ancient_smush_skull.glb` | `1×1` | Stylized cozy fossilized round brachycephalic dog skull on a small stone display plinth. |
| `squeaky_relic` | Fossil | `public/assets/models/critters/squeaky_relic.glb` | `1×1` | Ornate clay squeaky-toy figurine shaped like a tiny seated smush-faced hound. |
| `golden_dog_bone` | Fossil | `public/assets/models/critters/golden_dog_bone.glb` | `1×1` | Classic cartoon bone carved in shimmering matte gold with tiny paw-crest embossing. |
| `prehistoric_pug_pawprint` | Fossil | `public/assets/models/critters/prehistoric_pug_pawprint.glb` | `1×1` | Rounded flat sandstone slab with an indented stylized dog pawprint. |

---

## 6. Placeable Furniture & Decor (`src/data/furniture.ts`) — 14 Items

| Asset ID | Expected `.glb` Path | Tile Footprint | Target Height | Style Notes |
| --- | --- | --- | --- | --- |
| `pug_plushie` | `public/assets/models/furniture/pug_plushie.glb` | `1×1` | `0.65m` | Seated miniature low-poly fawn pug plush with red collar ribbon. |
| `paw_print_rug` | `public/assets/models/furniture/paw_print_rug.glb` | `2×1` | `0.04m` | Flat 2×1 woven mat with contrasting paw motif (walkable). |
| `bone_bench` | `public/assets/models/furniture/bone_bench.glb` | `2×1` | `0.85m` | Two-tile wooden slatted park bench with bone-knobbed side ends. |
| `fire_hydrant_lamp` | `public/assets/models/furniture/fire_hydrant_lamp.glb` | `1×1` | `1.25m` | Red stylized hydrant pedestal with brass cap and warm emissive lantern globe. |
| `doghouse_mailbox` | `public/assets/models/furniture/doghouse_mailbox.glb` | `1×1` | `1.15m` | Tall post holding a miniature gabled doghouse with tiny bone flag. |
| `treat_table` | `public/assets/models/furniture/treat_table.glb` | `2×1` | `0.78m` | Two-tile café table with cloth runner and miniature bone biscuit tray. |
| `cozy_dog_bed` | `public/assets/models/furniture/cozy_dog_bed.glb` | `2×1` | `0.36m` | Low cushioned rectangular bolster bed with cream center pillow and bone trim. |
| `wooden_stool` | `public/assets/models/furniture/wooden_stool.glb` | `1×1` | `0.52m` | Compact 4-legged round timber stool with lighter inset paw pad. |
| `potted_monstera` | `public/assets/models/furniture/potted_monstera.glb` | `1×1` | `1.10m` | Terracotta pot with cute sculpted pug-ear handles and broad green tropical leaves. |
| `garden_fountain` | `public/assets/models/furniture/garden_fountain.glb` | `2×2` | `1.50m` | 2×2 stone water basin with turquoise water disc and central sculpted pug finial. |
| `picnic_blanket` | `public/assets/models/furniture/picnic_blanket.glb` | `2×2` | `0.35m` | 2×2 flat red-and-cream checkered quilt with a small corner picnic basket (walkable). |
| `bookshelf_tower` | `public/assets/models/furniture/bookshelf_tower.glb` | `2×1` | `1.55m` | 2×1 tall wooden shelving unit filled with pastel spine blocks. |
| `campfire_pit` | `public/assets/models/furniture/campfire_pit.glb` | `1×1` | `0.58m` | Circle of smooth stones around crossed logs and faceted orange-gold flame. |
| `treat_vending_stand` | `public/assets/models/furniture/treat_vending_stand.glb` | `1×1` | `1.60m` | Compact wooden counter under a striped sunny awning with treat jars. |
| `felt_wall_wreath` | `public/assets/models/furniture/felt_wall_wreath.glb` | `1×1` (Wall) | `0.78m` | Needle-felted sage floral wreath with blush blossoms and crimson wool bow for interior walls. |
| `pendant_yarn_lamp` | `public/assets/models/furniture/pendant_yarn_lamp.glb` | `1×1` (Ceiling) | `0.90m` | Hanging cream-and-peach wool dome pendant lamp with warm glowing bulb for interior ceilings. |
| `paw_frame_art` | `public/assets/models/furniture/paw_frame_art.glb` | `1×1` (Wall) | `0.65m` | Framed oak wall plaque stitched with a coral felt paw emblem for interior walls. |
| `cozy_stereo_radio` | `public/assets/models/furniture/cozy_stereo_radio.glb` | `1×1` | `0.72m` | Retro walnut-and-cream felt radio stereo playing collectible K.K. Snort records indoors or outdoors. |
| `diy_workbench` | `public/assets/models/furniture/diy_workbench.glb` | `2×1` | `0.88m` | Honey-pine DIY crafting bench topped with blueprint roll and cozy red wool mallet. |
| `pattern_easel` | `public/assets/models/furniture/pattern_easel.glb` | `1×1` | `1.15m` | Cedar artist easel displaying any custom 32×32 Stitch Studio pattern canvas. |

---

## 7. Tools & Island World Structures (`src/data/items.ts`)

| Asset ID | Category | Expected `.glb` Path | Tile Footprint | Target Height | Style Notes |
| --- | --- | --- | --- | --- | --- |
| `fishing_rod` | Tool | `public/assets/models/tools/fishing_rod.glb` | Handheld | `1.15m` | Wooden casting rod with coral reel; origin at paw grip. |
| `critter_net` | Tool | `public/assets/models/tools/critter_net.glb` | Handheld | `0.95m` | Wooden handle with coral hoop and translucent mesh cone. |
| `shovel` | Tool | `public/assets/models/tools/shovel.glb` | Handheld | `0.90m` | Rounded island digging spade with wooden grip. |
| `axe` | Tool | `public/assets/models/tools/axe.glb` | Handheld | `0.80m` | Cozy rounded woodcutting hatchet. |
| `watering_can` | Tool | `public/assets/models/tools/watering_can.glb` | Handheld | `0.62m` | Mint-and-cream needle-felted watering can with brass rose sprinkler; origin at `ToolGrip`. |
| `player_tent` | Building | `public/assets/models/buildings/player_tent.glb` | `3×3` | `2.30m` | Cozy cream-and-coral A-frame canvas tent with rolled flap and tiny bone pennant. |
| `player_house` | Building | `public/assets/models/buildings/player_house.glb` | `3×3` | `3.10m` | Upgraded timber-and-cream cottage with terracotta shingle roof, warm glowing windows, chimney, and paw door knocker. |
| `shop_building` | Building | `public/assets/models/buildings/shop_building.glb` | `4×3` | `3.20m` | Tuxedo-trimmed boutique shop with striped awning, display shelf outside, and glowing lantern sign. |
| `museum_dropoff` | Building | `public/assets/models/buildings/museum_dropoff.glb` | `4×3` | `3.30m` | Columned stone-and-teal study pavilion with fossil crest pediment and outdoor donation crate. |
| `oak_tree` | Nature | `public/assets/models/nature/oak_tree.glb` | `1×1` | `3.20m` | Rounded low-poly canopy in clustered puffs over tapered trunk; hanging Biscuit Berries. |
| `pine_tree` | Nature | `public/assets/models/nature/pine_tree.glb` | `1×1` | `3.60m` | Stacked three-tier stylized conical evergreen for the elevated cliff meadow. |
| `island_rock` | Nature | `public/assets/models/nature/island_rock.glb` | `1×1` | `0.85m` | Faceted matte gray-warm boulder with tiny mossy tuft. |
| `wooden_bridge` | Prop | `public/assets/models/props/wooden_bridge.glb` | `4×2` | `0.75m` | Low plank bridge with rounded rail posts crossing the island river. |
| `cliff_ramp` | Prop | `public/assets/models/props/cliff_ramp.glb` | `2×2` | `1.44m` | Hand-felted cedar log cliff incline staircase with rope-lashed corner posts and moss tufts. |
| `dig_spot_marker` | Prop | `public/assets/models/props/dig_spot_marker.glb` | `1×1` | `0.08m` | Star-shaped earth crack relief indicating a buried fossil/relic. |
| `seaplane` | Prop | `public/assets/models/props/seaplane.glb` | `3×3` | `1.45m` | Needle-felted yellow-and-teal Smush Air seaplane with spinning `Propeller` node. |
| `wooden_pier` | Prop | `public/assets/models/props/wooden_pier.glb` | `2×3` | `0.92m` | Weathered timber seaplane dock pier with rope pilings and red-white felt buoy. |
| `treasure_chest` | Prop | `public/assets/models/props/treasure_chest.glb` | `1×1` | `0.72m` | Stitched wood-and-brass island reward chest with articulated `ChestLid` node. |
| `challenge_lantern` | Prop | `public/assets/models/props/challenge_lantern.glb` | `1×1` | `0.96m` | Mossy stone island shrine lantern with toggleable glowing `LanternGlow` crystal. |
| `star_shard` | Prop | `public/assets/models/props/star_shard.glb` | `1×1` | `0.46m` | Pillowy golden needle-felted 5-point star shard collectible with pink stitch sparkles. |
| `shrine_torii` | Landmark | `public/assets/models/props/shrine_torii.glb` | `3×1` | `3.15m` | Vermilion-red Sakura Shrine Torii arch with shimenawa rope and felt cherry blossoms. |
| `coastal_lighthouse` | Landmark | `public/assets/models/props/coastal_lighthouse.glb` | `2×2` | `3.85m` | Striped red-and-cream needle-felted lighthouse with glowing `BeaconLight` room. |
| `mushroom_gazebo` | Landmark | `public/assets/models/props/mushroom_gazebo.glb` | `3×3` | `3.05m` | Berry-red spotted giant mushroom pavilion with glowing `FairyGlow` bulbs. |
| `melody_bell` | Puzzle | `public/assets/models/props/melody_bell.glb` | `1×1` | `1.18m` | Needle-felted honey-cedar torii chime frame with golden bell and glowing `BellGlow` star clapper. |
| `paw_boulder` | Puzzle | `public/assets/models/props/paw_boulder.glb` | `1×1` | `0.78m` | Pushable mossy hand-felted granite boulder embossed with stitched gold paw-print emblems. |
| `paw_plate` | Puzzle | `public/assets/models/props/paw_plate.glb` | `1×1` | `0.10m` | Recessed octagonal carved stone pressure plate with luminous `PlateGlow` paw emblem. |
| `fossil_plinth` | Interior | `public/assets/models/props/fossil_plinth.glb` | `1×1` | `0.68m` | Walnut-and-cream display pedestal draped in stitched teal velvet for Smush Mart & Smush Museum. |
| `gacha_machine` | Interior | `public/assets/models/props/gacha_machine.glb` | `1×1` | `1.48m` | Retro coral-red needle-felted Mystery Gacha capsule machine with pastel wool capsules and `GachaDial`. |
| `cozy_quilt_bed` | Interior | `public/assets/models/props/cozy_quilt_bed.glb` | `2×1` | `0.88m` | Cozy rounded honey-oak bed frame with carved dog-paw headboard, plush patchwork terracotta/sage/butter wool quilt, and puffed cream pillow. |
| `wardrobe_mirror` | Interior | `public/assets/models/props/wardrobe_mirror.glb` | `1×1` | `1.40m` | Arched timber dresser standing mirror topped with pug ears, glossy sky-tint mirror glass, brass paw drawer pull, and hanging striped knit scarf. |
| `cottage_window` | Interior | `public/assets/models/props/cottage_window.glb` | `2×1` | `1.42m` | Sunlit cottage bay window with sky-and-cloud glow glass, cream-and-coral gingham pom-pom curtains, and terracotta potted succulent on the sill. |
| `loan_ledger_crate` | Interior | `public/assets/models/props/loan_ledger_crate.glb` | `1×1` | `0.78m` | Slatted rustic wooden storage crate with knotted rope handles topped by an open emerald-green loan ledger, cream feather quill, and tied Bell pouch. |
| `shop_checkout_counter` | Interior | `public/assets/models/props/shop_checkout_counter.glb` | `4×1` | `0.98m` | Dog-height walnut-and-cream boutique counter (`0.60m` worktop) with scalloped oak bays, stitched crimson-and-cream bunting, antique brass cash register, and wicker dog-biscuit basket. |
| `hot_item_chalkboard` | Interior | `public/assets/models/props/hot_item_chalkboard.glb` | `1×1` | `1.44m` | Honey-cedar A-frame chalkboard easel with twin brass hinges, forest-slate board displaying `"2×"` gold star & paw doodle, and pastel chalk sticks. |
| `museum_reception_desk` | Interior | `public/assets/models/props/museum_reception_desk.glb` | `2×1` | `0.92m` | Scholarly dark-walnut museum reception desk (`0.58m` worktop) with inlaid teal velvet front, brass paw shield, wool-bound books, brass service bell, and emerald banker's lamp. |
| `puzzle_reset` | Puzzle | `public/assets/models/props/puzzle_reset.glb` | `1×1` | `0.78m` | Mossy carved granite puzzle reset pedestal cradling a luminous sky-blue spiral crystal runestone. |
| `pug_stop_kiosk` | Home Station | `public/assets/models/props/pug_stop_kiosk.glb` | `1×1` | `1.82m` | Sculpted needle-felted mint Pug Stop ATM kiosk with scalloped coral-and-cream awning, Pug-eared honey roof, stitched paw crest, glowing pastel terminal screen, and brass ticket slot. |
| `bell_tree_sapling` | Nature | `public/assets/models/nature/bell_tree_sapling.glb` | `1×1` | `0.62m` | Plump needle-felted Bell-Blossom sapling with mossy soil mound, curved wool stem, three arched felt leaves, and golden bud. |
| `bell_tree_young` | Nature | `public/assets/models/nature/bell_tree_young.glb` | `1×1` | `1.75m` | Growing needle-felted Bell-Blossom tree with gnarled wool bark trunk, 7-puff cloud canopy, and tiny golden Bell buds. |
| `bell_tree_mature` | Nature | `public/assets/models/nature/bell_tree_mature.glb` | `1×1` | `2.45m` | Mature needle-felted Bell-Blossom orchard tree with 9-puff cloud canopy and 3 sculpted drawstring golden Bell pouches tied with crimson yarn bows. |
| `recipe_bottle` | Collectible | `public/assets/models/props/recipe_bottle.glb` | `1×1` | `0.34m` | Hand-blown sea-glass shoreline bottle with braided hemp twine collar, felted cork stopper, and rolled DIY parchment scroll tied with a coral yarn bow. |
| `glowing_bell_spot` | Collectible | `public/assets/models/props/glowing_bell_spot.glb` | `1×1` | `0.52m` | Needle-felted mossy soil crater mound cradling a glowing golden wool-light core and rising star-sparks. |
