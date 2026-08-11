// ==UserScript==
// @name         Ciplex — Controle de Pendências
// @namespace    https://github.com/gcgvet
// @version      1.0.0
// @description  Controle de pendências de consultas integrado ao relatório do Ciplex
// @author       gcgvet
// @match        https://ciplexsistemas.com/sistema/*
// @run-at       document-idle
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @updateURL    https://raw.githubusercontent.com/gcgvet/ciplex-controle-pendencias/main/ciplex-controle-pendencias.user.js
// @downloadURL  https://raw.githubusercontent.com/gcgvet/ciplex-controle-pendencias/main/ciplex-controle-pendencias.user.js
// ==/UserScript==

(function () {
  "use strict";

  const STORAGE_KEY = "ciplex-pendencias-v1";
  const ROOT_ID = "cpx-pendencias-root";
  const BUTTON_ID = "cpx-pendencias-open";
  const CIPLEX_ORIGIN = "https://ciplexsistemas.com";
  let registros = [];
  let alteracoesNaoExportadas = false;

  const normalizar = valor => String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR");

  const escaparHtml = valor => String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const hojeBr = () => new Intl.DateTimeFormat("pt-BR").format(new Date());

  function registroVazio() {
    return {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      cliente: "", animal: "", data: "", veterinario: "",
      pendencias: "", observacoes: "", clienteUrl: "", animalUrl: ""
    };
  }

  function sanearRegistro(item) {
    const base = registroVazio();
    for (const chave of Object.keys(base)) {
      if (chave === "id") continue;
      base[chave] = typeof item?.[chave] === "string" ? item[chave] : "";
    }
    if (typeof item?.id === "string" && item.id) base.id = item.id;
    return base;
  }

  function carregarLocal() {
    try {
      const salvos = GM_getValue(STORAGE_KEY, []);
      registros = Array.isArray(salvos) ? salvos.map(sanearRegistro) : [];
    } catch (erro) {
      console.warn("[Pendências Ciplex] Não foi possível recuperar os dados.", erro);
      registros = [];
    }
  }

  function persistir(marcarAlteracao = true) {
    GM_setValue(STORAGE_KEY, registros);
    if (marcarAlteracao) alteracoesNaoExportadas = true;
  }

  function adicionarBotaoAbertura() {
    if (document.getElementById(BUTTON_ID)) return;
    const botao = document.createElement("button");
    botao.id = BUTTON_ID;
    botao.type = "button";
    botao.textContent = "Pendências de consultas";
    botao.addEventListener("click", abrirControle);
    document.body.appendChild(botao);
  }

  function css() {
    return `
      #${BUTTON_ID}{position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:9px;
        padding:12px 16px;background:#0b4a3f;color:#fff;font:700 14px Arial,sans-serif;cursor:pointer;
        box-shadow:0 5px 18px #0003}
      #${ROOT_ID}{--verde:#0b4a3f;--laranja:#f05a2a;--fundo:#f7f5f1;--borda:#d7d9d5;--texto:#25312e;
        position:fixed;inset:0;z-index:2147483640;background:var(--fundo);color:var(--texto);overflow:auto;
        font-family:Arial,Helvetica,sans-serif}
      #${ROOT_ID} *{box-sizing:border-box}
      #${ROOT_ID} .pagina{max-width:1700px;margin:auto;padding:24px}
      #${ROOT_ID} .topo{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:14px}
      #${ROOT_ID} h1{margin:0 0 4px;color:var(--verde);font-size:25px}
      #${ROOT_ID} .sub{margin:0;color:#66716e;font-size:13px}
      #${ROOT_ID} .barra{display:flex;align-items:end;gap:8px;flex-wrap:wrap;margin:13px 0}
      #${ROOT_ID} label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:#53615d}
      #${ROOT_ID} button{border:0;border-radius:7px;padding:9px 12px;font-weight:700;cursor:pointer}
      #${ROOT_ID} button:hover{filter:brightness(.94)}
      #${ROOT_ID} .primario{background:var(--verde);color:#fff}.laranja{background:var(--laranja);color:#fff}
      #${ROOT_ID} .azul{background:#2774b8;color:#fff}.roxo{background:#7a4b93;color:#fff}
      #${ROOT_ID} .perigo{background:#f4e5e3;color:#a63b32}.neutro{background:#e6e9e8;color:#33423e}
      #${ROOT_ID} input,#${ROOT_ID} textarea,#${ROOT_ID} select{width:100%;border:1px solid #c9cfcc;border-radius:6px;
        padding:8px 9px;background:#fff;color:var(--texto);font:14px Arial,sans-serif}
      #${ROOT_ID} input[type=date]{min-width:145px}#${ROOT_ID} select{min-width:220px}
      #${ROOT_ID} textarea{min-height:68px;resize:vertical;line-height:1.35}
      #${ROOT_ID} .tabela-wrap{overflow:auto;border:1px solid var(--borda);border-radius:9px;background:#fff}
      #${ROOT_ID} table{width:100%;min-width:1370px;border-collapse:collapse;table-layout:fixed}
      #${ROOT_ID} th{background:var(--verde);color:#fff;text-align:left;padding:10px 8px;font-size:13px}
      #${ROOT_ID} th:nth-child(1){width:16%}#${ROOT_ID} th:nth-child(2){width:10%}
      #${ROOT_ID} th:nth-child(3){width:9%}#${ROOT_ID} th:nth-child(4){width:15%}
      #${ROOT_ID} th:nth-child(5){width:25%}#${ROOT_ID} th:nth-child(6){width:16%}
      #${ROOT_ID} th:nth-child(7){width:9%}
      #${ROOT_ID} td{padding:7px;border-bottom:1px solid var(--borda);vertical-align:top}
      #${ROOT_ID} tbody tr:nth-child(even){background:#fbfcfb}
      #${ROOT_ID} .campo-link{display:flex;gap:5px;align-items:flex-start}
      #${ROOT_ID} .abrir{padding:8px 9px;background:#e8f3f0;color:var(--verde);text-decoration:none;border-radius:6px;
        font-weight:700;white-space:nowrap}.abrir.inativo{display:none}
      #${ROOT_ID} .acoes{display:flex;gap:5px;flex-wrap:wrap}
      #${ROOT_ID} .acoes button{font-size:12px;padding:7px 8px}
      #${ROOT_ID} .vazio{padding:34px;text-align:center;color:#71807c}
      #${ROOT_ID} .aviso{position:fixed;right:22px;bottom:22px;padding:12px 16px;border-radius:8px;background:var(--verde);
        color:#fff;box-shadow:0 5px 18px #0003;opacity:0;transform:translateY(8px);pointer-events:none;transition:.2s}
      #${ROOT_ID} .aviso.visivel{opacity:1;transform:none}
      #${ROOT_ID} .carregando{opacity:.6;pointer-events:none}
      @media(max-width:800px){#${ROOT_ID} .topo{flex-direction:column}#${ROOT_ID} .pagina{padding:14px}}
    `;
  }

  function abrirControle() {
    if (document.getElementById(ROOT_ID)) return;
    const raiz = document.createElement("section");
    raiz.id = ROOT_ID;
    raiz.innerHTML = `
      <style>${css()}</style>
      <main class="pagina">
        <div class="topo"><div><h1>Pendências de consultas</h1>
          <p class="sub">Dados salvos somente neste navegador. Cliente e animal abrem a ficha do Ciplex em outra aba.</p></div>
          <button class="neutro" data-acao="fechar">Fechar controle</button></div>
        <div class="barra">
          <label>Data inicial<input type="date" id="cpx-data-inicial"></label>
          <label>Data final<input type="date" id="cpx-data-final"></label>
          <button class="azul" data-acao="buscar">Buscar no Ciplex</button>
          <button class="perigo" data-acao="limpar">Limpar controle</button>
          <button class="roxo" data-acao="copiar-observacoes">Copiar observações</button>
          <select id="cpx-veterinario"><option value="">Selecione o veterinário</option></select>
          <button class="laranja" data-acao="copiar-veterinario">Copiar por veterinário</button>
          <button class="primario" data-acao="adicionar">+ Adicionar linha</button>
        </div>
        <div class="tabela-wrap"><table><thead><tr><th>Cliente</th><th>Animal</th><th>Data</th>
          <th>Médico Veterinário</th><th>Pendências</th><th>Observações</th><th>Ações</th></tr></thead>
          <tbody id="cpx-corpo"></tbody></table></div>
        <div class="barra" style="justify-content:flex-end">
          <button class="primario" data-acao="adicionar">+ Adicionar linha</button>
          <button class="primario" data-acao="salvar">Salvar planilha</button>
        </div>
      </main><div class="aviso" id="cpx-aviso"></div>`;
    document.body.appendChild(raiz);
    const dataIso = new Date().toISOString().slice(0, 10);
    raiz.querySelector("#cpx-data-inicial").value = dataIso;
    raiz.querySelector("#cpx-data-final").value = dataIso;
    raiz.addEventListener("click", tratarClique);
    raiz.addEventListener("input", tratarEdicao);
    renderizar();
  }

  function fecharControle() {
    document.getElementById(ROOT_ID)?.remove();
  }

  function tratarClique(evento) {
    const acao = evento.target.closest("[data-acao]")?.dataset.acao;
    if (!acao) return;
    if (acao === "fechar") fecharControle();
    if (acao === "buscar") buscarNoCiplex();
    if (acao === "adicionar") {
      registros.push(registroVazio());
      persistir();
      renderizar();
    }
    if (acao === "limpar") limparControle();
    if (acao === "salvar") salvarPlanilha();
    if (acao === "copiar-observacoes") copiarObservacoes();
    if (acao === "copiar-veterinario") copiarPorVeterinario();
    if (acao === "copiar") copiarLinha(acaoRegistro(evento));
    if (acao === "remover") removerLinha(acaoRegistro(evento));
  }

  function acaoRegistro(evento) {
    const id = evento.target.closest("tr")?.dataset.id;
    return registros.find(item => item.id === id);
  }

  function tratarEdicao(evento) {
    const campo = evento.target.dataset.campo;
    const id = evento.target.closest("tr")?.dataset.id;
    if (!campo || !id) return;
    const item = registros.find(registro => registro.id === id);
    if (!item) return;
    item[campo] = evento.target.value;
    persistir();
    if (campo === "veterinario") atualizarVeterinarios();
  }

  function renderizar() {
    const corpo = document.querySelector(`#${ROOT_ID} #cpx-corpo`);
    if (!corpo) return;
    if (!registros.length) {
      corpo.innerHTML = `<tr><td colspan="7" class="vazio">Nenhum atendimento carregado. Escolha o período e clique em “Buscar no Ciplex”.</td></tr>`;
      atualizarVeterinarios();
      return;
    }

    corpo.innerHTML = registros.map(item => `
      <tr data-id="${escaparHtml(item.id)}">
        ${celulaNome(item, "cliente", "clienteUrl", "cliente")}
        ${celulaNome(item, "animal", "animalUrl", "animal")}
        <td><input data-campo="data" value="${escaparHtml(item.data)}" aria-label="Data"></td>
        <td><input data-campo="veterinario" value="${escaparHtml(item.veterinario)}" aria-label="Médico Veterinário"></td>
        <td><textarea data-campo="pendencias" aria-label="Pendências">${escaparHtml(item.pendencias)}</textarea></td>
        <td><textarea data-campo="observacoes" aria-label="Observações">${escaparHtml(item.observacoes)}</textarea></td>
        <td><div class="acoes"><button class="laranja" data-acao="copiar">Copiar</button>
          <button class="perigo" data-acao="remover">Remover</button></div></td>
      </tr>`).join("");

    atualizarVeterinarios();
  }

  function celulaNome(item, campo, campoUrl, rotulo) {
    const url = urlSegura(item[campoUrl]);
    return `<td><div class="campo-link"><input data-campo="${campo}" value="${escaparHtml(item[campo])}" aria-label="${rotulo}">
      <a class="abrir${url ? "" : " inativo"}" href="${escaparHtml(url)}" target="_blank" rel="noopener" title="Abrir ${rotulo} no Ciplex">Abrir ↗</a></div></td>`;
  }

  function urlSegura(url) {
    try {
      const resolvida = new URL(url, CIPLEX_ORIGIN);
      return resolvida.origin === CIPLEX_ORIGIN ? resolvida.href : "";
    } catch {
      return "";
    }
  }

  function atualizarVeterinarios() {
    const seletor = document.querySelector(`#${ROOT_ID} #cpx-veterinario`);
    if (!seletor) return;
    const anterior = seletor.value;
    const mapa = new Map();

    registros.forEach(item => {
      if (item.veterinario.trim()) {
        mapa.set(normalizar(item.veterinario), item.veterinario.trim());
      }
    });

    const nomes = [...mapa.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
    seletor.innerHTML = `<option value="">Selecione o veterinário</option>` + nomes.map(nome =>
      `<option value="${escaparHtml(nome)}">${escaparHtml(nome)}</option>`).join("");

    if (nomes.includes(anterior)) seletor.value = anterior;
  }

  function dataBr(dataIso) {
    const [ano, mes, dia] = dataIso.split("-");
    return `${dia}/${mes}/${ano}`;
  }

  async function buscarNoCiplex() {
    const raiz = document.getElementById(ROOT_ID);
    const inicio = raiz.querySelector("#cpx-data-inicial").value;
    const fim = raiz.querySelector("#cpx-data-final").value;

    if (!inicio || !fim) return alert("Informe as datas inicial e final.");
    if (inicio > fim) return alert("A data inicial não pode ser posterior à data final.");

    if (registros.length && !confirm("A busca substituirá os registros atuais. Deseja continuar?")) {
      return;
    }

    raiz.classList.add("carregando");

    try {
      const periodo = `${dataBr(inicio)} - ${dataBr(fim)}`;
      const endpoint = `/sistema/relatorios_atendimento/exibir_atendimentos_realizados?${new URLSearchParams({
        "data[periodo]": periodo
      })}`;

      const resposta = await fetch(endpoint, {
        credentials: "include",
        headers: {
          "X-Requested-With": "XMLHttpRequest"
        }
      });

      if (!resposta.ok) {
        throw new Error(`O Ciplex respondeu com o código ${resposta.status}.`);
      }

      const texto = await resposta.text();

      if (/login|entrar no sistema/i.test(texto) && !/<table/i.test(texto)) {
        throw new Error("A sessão do Ciplex parece ter expirado.");
      }

      const importados = extrairAtendimentos(texto);
      registros = importados;
      persistir();
      renderizar();

      if (importados.length) {
        mostrarAviso(
          `${importados.length} atendimento${importados.length > 1 ? "s" : ""} carregado${importados.length > 1 ? "s" : ""}!`
        );
      } else {
        alert("O relatório foi lido, mas não contém itens com “consulta” ou “retorno”.");
      }
    } catch (erro) {
      console.error("[Pendências Ciplex]", erro);
      alert(`Não foi possível buscar os atendimentos.\n\n${erro.message}`);
    } finally {
      raiz.classList.remove("carregando");
    }
  }

  function extrairAtendimentos(html) {
    const documento = new DOMParser().parseFromString(html, "text/html");

    const tabela = [...documento.querySelectorAll("table")].find(elemento => {
      const cabecalhos = [...elemento.querySelectorAll("thead th")]
        .map(th => normalizar(th.textContent));

      return cabecalhos.includes("item") && cabecalhos.includes("animal");
    });

    if (!tabela) {
      throw new Error("A tabela de atendimentos não foi encontrada na resposta do Ciplex.");
    }

    return [...tabela.querySelectorAll("tbody tr")].map(linha => {
      const celulas = linha.querySelectorAll("td");
      if (celulas.length < 5) return null;

      const item = normalizar(celulas[3].textContent);

      if (!item.includes("consulta") && !item.includes("retorno")) {
        return null;
      }

      const clienteLink = celulas[1].querySelector("a");
      const animalLink = celulas[2].querySelector("a");

      return sanearRegistro({
        cliente: clienteLink?.textContent.trim() || celulas[1].textContent.trim(),
        animal: animalLink?.textContent.trim() || celulas[2].textContent.trim(),
        data: celulas[0].textContent.trim(),
        veterinario: celulas[4].textContent.trim(),
        clienteUrl: clienteLink?.getAttribute("href") || "",
        animalUrl: animalLink?.getAttribute("href") || ""
      });
    }).filter(Boolean);
  }

  function limparControle() {
    if (registros.length && !confirm("Apagar todos os registros deste controle?")) {
      return;
    }

    registros = [];
    persistir();
    renderizar();
  }

  function removerLinha(item) {
    if (!item || !confirm("Deseja remover esta linha?")) return;
    registros = registros.filter(registro => registro.id !== item.id);
    persistir();
    renderizar();
  }

  function textoLinha(item) {
    return `${item.animal.trim()} - ${item.cliente.trim()} - Consulta em ${item.data.trim()} - Pendências:\n${item.pendencias.trim()}`;
  }

  function copiar(texto) {
    try {
      GM_setClipboard(texto, "text");
    } catch {
      navigator.clipboard.writeText(texto);
    }

    mostrarAviso("Texto copiado!");
  }

  function copiarLinha(item) {
    if (item) copiar(textoLinha(item));
  }

  function copiarPorVeterinario() {
    const nome = document.querySelector(`#${ROOT_ID} #cpx-veterinario`)?.value.trim();

    if (!nome) {
      return alert("Selecione um médico veterinário.");
    }

    const itens = registros.filter(
      item => normalizar(item.veterinario) === normalizar(nome)
    );

    if (!itens.length) {
      return alert("Não há pacientes associados a esse médico veterinário.");
    }

    copiar(itens.map(textoLinha).join("\n\n"));
  }

  function copiarObservacoes() {
    const itens = registros.filter(item => item.observacoes.trim());

    if (!itens.length) {
      return alert("Não há observações preenchidas para copiar.");
    }

    copiar(
      itens.map(item =>
        `${item.animal.trim()} - ${item.cliente.trim()} - ${item.veterinario.trim()} - Consulta em ${item.data.trim()} - Observações:\n${item.observacoes.trim()}`
      ).join("\n\n")
    );
  }

  function salvarPlanilha() {
    const linhas = registros.map(item => `
      <tr>
        <td>${escaparHtml(item.cliente)}</td>
        <td>${escaparHtml(item.animal)}</td>
        <td>${escaparHtml(item.data)}</td>
        <td>${escaparHtml(item.veterinario)}</td>
        <td>${escaparHtml(item.pendencias).replace(/\n/g, "<br>")}</td>
        <td>${escaparHtml(item.observacoes).replace(/\n/g, "<br>")}</td>
      </tr>
    `).join("");

    const conteudo = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    table {
      border-collapse: collapse;
      font-family: Arial;
    }

    th {
      background: #0b4a3f;
      color: #fff;
    }

    th, td {
      border: 1px solid #c9cfcc;
      padding: 8px;
      vertical-align: top;
    }

    .p {
      width: 420px;
    }

    .o {
      width: 260px;
    }
  </style>
</head>
<body>
  <table>
    <thead>
      <tr>
        <th>Cliente</th>
        <th>Animal</th>
        <th>Data</th>
        <th>Médico Veterinário</th>
        <th class="p">Pendências</th>
        <th class="o">Observações</th>
      </tr>
    </thead>
    <tbody>${linhas}</tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(["\uFEFF", conteudo], {
      type: "application/vnd.ms-excel;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `pendencias de consultas ${hojeBr().replaceAll("/", "-")}.xls`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    alteracoesNaoExportadas = false;
    mostrarAviso("Planilha salva!");
  }

  function mostrarAviso(texto) {
    const aviso = document.querySelector(`#${ROOT_ID} #cpx-aviso`);
    if (!aviso) return;

    aviso.textContent = texto;
    aviso.classList.add("visivel");

    setTimeout(() => aviso.classList.remove("visivel"), 1800);
  }

  window.addEventListener("beforeunload", evento => {
    if (!alteracoesNaoExportadas) return;

    evento.preventDefault();
    evento.returnValue = "";
  });

  carregarLocal();
  adicionarBotaoAbertura();

  new MutationObserver(adicionarBotaoAbertura).observe(
    document.documentElement,
    {
      childList: true,
      subtree: true
    }
  );
})();
