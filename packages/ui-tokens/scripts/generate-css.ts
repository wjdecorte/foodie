// Run: pnpm --filter @askkevin/ui-tokens generate  (Node >= 24 strips types natively)
import { writeFileSync } from "node:fs";
import { buildCss, buildTailwindCss } from "../src/css.ts";
import { tokens } from "../src/tokens.ts";

const out = (name: string) => new URL(`../src/${name}`, import.meta.url);
writeFileSync(out("tokens.css"), buildCss(tokens));
writeFileSync(out("tailwind.css"), buildTailwindCss(tokens));
console.log("wrote src/tokens.css and src/tailwind.css");
