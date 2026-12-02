const rules = [
  {
    type: "input",
    field: "apiKey" as const,
    title: "API Key",
    value: "",
    props: { type: "password", showPassword: true, autocomplete: "off" },
  },
];

export default {
  id: "xAi" as const,
  label: "xAI Grok",
  icon: "data:image/svg+xml;base64,PHN2ZyBmaWxsPSIjOEE4QThBIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGhlaWdodD0iMWVtIiBzdHlsZT0iZmxleDpub25lO2xpbmUtaGVpZ2h0OjEiIHZpZXdCb3g9IjAgMCAyNCAyNCIgd2lkdGg9IjFlbSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU+R3JvazwvdGl0bGU+PHBhdGggZD0iTTYuNDY5IDguNzc2TDE2LjUxMiAyM2gtNC40NjRMMi4wMDUgOC43NzZINi40N3ptLS4wMDQgNy45bDIuMjMzIDMuMTY0TDYuNDY3IDIzSDJsNC40NjUtNi4zMjR6TTIyIDIuNTgyVjIzaC0zLjY1OVY3Ljc2NEwyMiAyLjU4MnpNMjIgMWwtOS45NTIgMTQuMDk1LTIuMjMzLTMuMTYzTDE3LjUzMyAxSDIyeiI+PC9wYXRoPjwvc3ZnPg==",
  version: "1.0.0",
  apiUrl: "https://api.x.ai/v1",
  protocol: "openai-completions",
  readme: "xAI Grok 提供的模型列表",
  rules,
  models: [
    { id: "grok-4.6", label: "Grok 4.6", type: "text" },
    { id: "grok-4.5", label: "Grok 4.5", type: "text" },
    { id: "grok-4.3", label: "Grok 4.3", type: "text" },
  ],
} satisfies ProviderDefinition<typeof rules>;
