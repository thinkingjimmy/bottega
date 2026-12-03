# Task Board

> L2 | Parent [Starters](../README.md)

- `app.json` declares the manifest and its data dependency.
- `index.html` contains the UI and behavior.

Create the `tasks` table with the Base tools, using a purpose description and adapting this SQL to the project.

```sql
CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'To do')
```

[PROTOCOL]: Update this header when making changes.
