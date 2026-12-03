# Base source provenance

> L3 | Parent [Base README](./README.md)
> [PROTOCOL]: Update this header when making changes.

Base reuses code from the earlier Bottega app by Jimmy Wong, which is MIT-licensed. The source of that app is public in the archived [bottega-legacy repository](https://github.com/thinkingjimmy/bottega-legacy). See [LICENSE](./LICENSE).

| Source in the earlier app                     | Destination and reuse                                                                                                                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/base-core/src`                      | `src/core` carries forward the column and row model, text projection, and date handling.                                                                                                                        |
| `packages/base-ui/src`                        | `src/ui` adapts the table, list, Kanban, chart, gallery, and map. It retains the five language catalogs and the table, chart, and map concepts while replacing snapshot reads with SQLite pages and aggregates. |
| `packages/ui/src/components/{ui,ai-elements}` | `src/components` ports the selected buttons, inputs, dialogs, scroll surfaces, menu, selection, command, calendar, tooltip, and loading components.                                                             |
| `packages/ui/src/{hooks,lib}`                 | `src/components` ports the device and resize hooks and the class and errors helpers.                                                                                                                            |
| `packages/sdk/contracts`                      | The export was checked for dependencies of the old code. Storage and plugin contracts were replaced by the SQLite view and column types in `src/core/model`.                                                    |

The sources were obtained with Git's archive of one fixed revision of that app's development repository. The adapted source excludes tests, cloud sync, the owner key, promotion, record plugin surfaces, the old snapshot/IPC implementation, and the native attachment pipeline. The App SDK owns the connection to project data and files.

M6 table creation, structure editing, and CSV use the Bottega SDK over SQLite. Their storage code was written for this project.
