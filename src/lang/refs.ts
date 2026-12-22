import type { EdgeKind } from '../ir/types';

/** One import statement of a non-JS language, already resolved to files inside the input. */
export interface LangRef {
  from: string;
  /** Every file the statement links to; a wildcard import can name several. */
  targets: string[];
  kind: EdgeKind;
}
