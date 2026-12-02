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
  id: "moonshot" as const,
  label: "Moonshot Kimi",
  icon: "data:image/svg+xml;base64,PHN2ZyBmaWxsPSIjMTc4M0ZGIiBmaWxsLXJ1bGU9ImV2ZW5vZGQiIGhlaWdodD0iMWVtIiBzdHlsZT0iZmxleDpub25lO2xpbmUtaGVpZ2h0OjEiIHZpZXdCb3g9IjAgMCAyNCAyNCIgd2lkdGg9IjFlbSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU+S2ltaTwvdGl0bGU+PHBhdGggZD0iTTIxLjg0NiAwYTEuOTIzIDEuOTIzIDAgMTEwIDMuODQ2SDIwLjE1YS4yMjYuMjI2IDAgMDEtLjIyNy0uMjI2VjEuOTIzQzE5LjkyMy44NjEgMjAuNzg0IDAgMjEuODQ2IDB6Ij48L3BhdGg+PHBhdGggZD0iTTExLjA2NSAxMS4xOTlsNy4yNTctNy4yYy4xMzctLjEzNi4wNi0uNDEtLjExNi0uNDFIMTQuM2EuMTY0LjE2NCAwIDAwLS4xMTcuMDUxbC03LjgyIDcuNzU2Yy0uMTIyLjEyLS4zMDIuMDEzLS4zMDItLjE3OVYzLjgyYzAtLjEyNy0uMDgzLS4yMy0uMTg1LS4yM0gzLjE4NmMtLjEwMyAwLS4xODYuMTAzLS4xODYuMjNWMTkuNzdjMCAuMTI4LjA4My4yMy4xODYuMjNoMi42OWMuMTAzIDAgLjE4Ni0uMTAyLjE4Ni0uMjN2LTMuMjVjMC0uMDY5LjAyNS0uMTM1LjA2OS0uMTc4bDIuNDI0LTIuNDA2YS4xNTguMTU4IDAgMDEuMjA1LS4wMjNsNi40ODQgNC43NzJhNy42NzcgNy42NzcgMCAwMDMuNDUzIDEuMjgzYy4xMDguMDEyLjItLjA5NS4yLS4yM3YtMy4wNmMwLS4xMTctLjA3LS4yMTItLjE2NC0uMjI3YTUuMDI4IDUuMDI4IDAgMDEtMi4wMjctLjgwN2wtNS42MTMtNC4wNjRjLS4xMTctLjA3OC0uMTMyLS4yNzktLjAyOC0uMzgxeiI+PC9wYXRoPjwvc3ZnPg==",
  version: "1.0.0",
  apiUrl: "https://api.moonshot.cn/v1",
  protocol: "openai-completions",
  readme: "Moonshot Kimi 提供的模型列表",
  rules,
  models: [
    { id: "kimi-k3", label: "Kimi K3", type: "text" },
    { id: "kimi-k2.7-code", label: "Kimi K2.7 Code", type: "text" },
    { id: "kimi-k2.7-code-highspeed", label: "Kimi K2.7 Code HighSpeed", type: "text" },
    { id: "kimi-k2.6", label: "Kimi K2.6", type: "text" },
    { id: "kimi-k2.5", label: "Kimi K2.5", type: "text" },
    { id: "kimi-k2-thinking", label: "Kimi K2 Thinking", type: "text" },
  ],
} satisfies ProviderDefinition<typeof rules>;
