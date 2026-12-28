// テストで使う、Arc と Dia のファイルの見本。形は本物に合わせ、使わない項目は省いてある。

const custom = (directoryBasename) => ({ custom: { _0: { directoryBasename, machineID: "m" } } });

/** Arc の StorableSidebar.json。スペース「仕事」と「個人」があり、プロファイルはそれぞれ別。 */
export function arcFile(origin) {
  const items = [];
  const add = (id, childrenIds, data, title = null) => items.push(id, { id, title, childrenIds, data });
  const tab = (id, title = null, savedURL = `${origin}/${id}`) => add(id, [], { tab: { savedTitle: `保存 ${id}`, savedURL } }, title);
  const box = (id, ...children) => add(id, children, { itemContainer: {} });
  const folder = (id, title, ...children) => add(id, children, { list: {} }, title);

  box("top-work", "mail");
  tab("mail", "メール");
  box("work-pinned", "docs", "wiki", "empty", "settings");
  folder("docs", "資料", "spec", "old", "plan");
  tab("spec");
  folder("old", "過去", "old1");
  tab("old1");
  tab("plan");
  tab("wiki", "社内 wiki");
  folder("empty", "空");
  tab("settings", null, "arc://settings");
  box("work-unpinned", "temp");
  tab("temp");

  box("top-home", "news");
  tab("news");
  box("home-pinned", "shop");
  tab("shop");
  box("home-unpinned");

  const space = (id, title, profile, name) => [id, { id, title, profile, containerIDs: ["unpinned", `${name}-unpinned`, "pinned", `${name}-pinned`] }];
  return JSON.stringify({
    version: 1,
    sidebar: {
      containers: [
        { global: {} },
        {
          items,
          spaces: [...space("s1", "仕事", { default: true }, "work"), ...space("s2", "個人", custom("Profile 1"), "home")],
          topAppsContainerIDs: [custom("Profile 1"), "top-home", { default: true }, "top-work"],
        },
      ],
    },
  });
}

/** Dia が書き出す Markdown。プロファイル「Work」と「Personal」がある。 */
export const diaFile = (origin) => `# Work

## Favorites
- ${origin}/mail
- dia://settings

## Tabs
- ${origin}/loose

### docs
- ${origin}/spec

#### old
- ${origin}/old1

### empty

# Nothing

# Personal

## Favorites
- ${origin}/news
`;
