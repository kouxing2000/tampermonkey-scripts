# shared/

Common helpers shared across userscripts. Import them with a relative path
from a script's `src/`, e.g.:

```js
import { gmGet, gmSet } from '../../../shared/gm.js';
```

esbuild bundles everything into each script's single `.user.js`, so shared code
is inlined per script — no runtime dependency.

Nothing lives here yet. Extract a helper the second time you copy-paste it
between scripts (de-dup on repetition, don't speculate up front).
