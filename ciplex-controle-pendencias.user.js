// ==UserScript==
// @name         Ciplex — Controle de Pendências
// @namespace    https://github.com/gcgvet
// @version      2.0.1
// @description  Avaliação estruturada de consultas integrada ao relatório do Ciplex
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

  const STORAGE_KEY = "ciplex-pendencias-v2";
  const LEGACY_STORAGE_KEY = "ciplex-pendencias-v1";
  const ROOT_ID = "cpx-pendencias-root";
  const BUTTON_ID = "cpx-pendencias-open";
  const MODAL_ID = "cpx-avaliacao-modal";
  const CIPLEX_ORIGIN = "https://ciplexsistemas.com";
  const CRITERIOS = [
    { chave: "completude", rotulo: "Completude" },
    { chave: "suficiencia", rotulo: "Suficiência" },
    { chave: "coerencia", rotulo: "Coerência" },
    { chave: "documentacao", rotulo: "Documentação" }
  ];

  let registros = [];
  let alteracoesNaoExportadas = false;
  let avaliacaoEmEdicao = null;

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

  function criterioVazio() {
    return { adequado: true, comentario: "" };
  }

  function registroVazio() {
    return {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
      cliente: "",
      animal: "",
      data: "",
      veterinario: "",
      clienteId: "",
      pacienteId: "",
      clienteUrl: "",
      animalUrl: "",
      avaliado: false,
      completude: criterioVazio(),
      suficiencia: criterioVazio(),
      coerencia: criterioVazio(),
      documentacao: criterioVazio(),
      observacoesGerais: ""
    };
  }

  function sanearCriterio(valor) {
    return {
      adequado: typeof valor?.adequado === "boolean" ? valor.adequado : true,
      comentario: typeof valor?.comentario === "string" ? valor.comentario : ""
    };
  }

  function sanearRegistro(item) {
    const base = registroVazio();
    const camposTexto = [
      "cliente", "animal", "data", "veterinario", "clienteId", "pacienteId",
      "clienteUrl", "animalUrl", "observacoesGerais"
    ];

    camposTexto.forEach(chave => {
      base[chave] = typeof item?.[chave] === "string" ? item[chave] : "";
    });

    if (typeof item?.id === "string" && item.id) base.id = item.id;
    base.avaliado = item?.avaliado === true;
    CRITERIOS.forEach(({ chave }) => { base[chave] = sanearCriterio(item?.[chave]); });

    // Migração da versão 1: preserva o texto livre antigo sem tentar classificá-lo.
    const pendenciaAntiga = typeof item?.pendencias === "string" ? item.pendencias.trim() : "";
    const observacaoAntiga = typeof item?.observacoes === "string" ? item.observacoes.trim() : "";
    if (!base.observacoesGerais.trim() && (pendenciaAntiga || observacaoAntiga)) {
      base.observacoesGerais = [
        pendenciaAntiga ? `Pendências do registro anterior:\n${pendenciaAntiga}` : "",
        observacaoAntiga ? `Observações do registro anterior:\n${observacaoAntiga}` : ""
      ].filter(Boolean).join("\n\n");
    }

    if (!base.clienteId) base.clienteId = extrairIds(base.clienteUrl).clienteId;
    const idsAnimal = extrairIds(base.animalUrl);
    if (!base.clienteId) base.clienteId = idsAnimal.clienteId;
    if (!base.pacienteId) base.pacienteId = idsAnimal.pacienteId;
    return base;
  }

  function carregarLocal() {
    try {
      const atuais = GM_getValue(STORAGE_KEY, null);
      const antigos = atuais === null ? GM_getValue(LEGACY_STORAGE_KEY, []) : [];
      const salvos = atuais === null ? antigos : atuais;
      registros = Array.isArray(salvos) ? salvos.map(sanearRegistro) : [];
      if (atuais === null && registros.length) GM_setValue(STORAGE_KEY, registros);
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
    botao.textContent = "Avaliação de consultas";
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
      #${ROOT_ID} h2{margin:0;color:var(--verde);font-size:21px}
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
      #${ROOT_ID} table{width:100%;min-width:1160px;border-collapse:collapse;table-layout:fixed}
      #${ROOT_ID} th{background:var(--verde);color:#fff;text-align:left;padding:10px 8px;font-size:13px}
      #${ROOT_ID} th:nth-child(1){width:22%}#${ROOT_ID} th:nth-child(2){width:14%}
      #${ROOT_ID} th:nth-child(3){width:11%}#${ROOT_ID} th:nth-child(4){width:21%}
      #${ROOT_ID} th:nth-child(5){width:20%}#${ROOT_ID} th:nth-child(6){width:12%}
      #${ROOT_ID} td{padding:7px;border-bottom:1px solid var(--borda);vertical-align:top}
      #${ROOT_ID} tbody tr:nth-child(even){background:#fbfcfb}
      #${ROOT_ID} .campo-link{display:flex;gap:5px;align-items:flex-start}
      #${ROOT_ID} .abrir{padding:8px 9px;background:#e8f3f0;color:var(--verde);text-decoration:none;border-radius:6px;
        font-weight:700;white-space:nowrap}.abrir.inativo{display:none}
      #${ROOT_ID} .acoes{display:flex;gap:5px;flex-wrap:wrap}
      #${ROOT_ID} .acoes button{font-size:12px;padding:7px 8px}
      #${ROOT_ID} .avaliacao-resumo{display:flex;flex-direction:column;gap:7px}
      #${ROOT_ID} .status{display:inline-flex;align-items:center;width:max-content;border-radius:999px;padding:4px 8px;
        font-size:11px;font-weight:700;background:#fff1cf;color:#7b5700}
      #${ROOT_ID} .status.ok{background:#dcefe9;color:#0b4a3f}.status.erro{background:#f4e5e3;color:#9d3028}
      #${ROOT_ID} .vazio{padding:34px;text-align:center;color:#71807c}
      #${ROOT_ID} .aviso{position:fixed;right:22px;bottom:22px;padding:12px 16px;border-radius:8px;background:var(--verde);
        color:#fff;box-shadow:0 5px 18px #0003;opacity:0;transform:translateY(8px);pointer-events:none;transition:.2s}
      #${ROOT_ID} .aviso.visivel{opacity:1;transform:none}
      #${ROOT_ID} .carregando{opacity:.6;pointer-events:none}
      #${ROOT_ID} .modal-fundo{position:fixed;inset:0;z-index:20;background:#0008;display:flex;align-items:center;
        justify-content:center;padding:18px}
      #${ROOT_ID} .cpx-modal-painel{display:block;position:relative;width:min(900px,100%);max-height:94vh;overflow:auto;background:var(--fundo);border-radius:12px;
        box-shadow:0 18px 60px #0006}
      #${ROOT_ID} .modal-topo{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:20px 22px;
        border-bottom:1px solid var(--borda);background:#fff;border-radius:12px 12px 0 0}
      #${ROOT_ID} .modal-corpo{padding:18px 22px}.criterio{background:#fff;border:1px solid var(--borda);border-radius:9px;
        padding:14px;margin-bottom:10px}
      #${ROOT_ID} .criterio-topo{display:flex;align-items:center;justify-content:space-between;gap:15px;margin-bottom:9px}
      #${ROOT_ID} .criterio-titulo{font-size:15px;font-weight:700;color:var(--verde)}
      #${ROOT_ID} .toggle-wrap{display:flex;flex-direction:row;align-items:center;gap:8px;font-size:12px}
      #${ROOT_ID} .toggle-wrap input{position:absolute;opacity:0;width:1px;height:1px}
      #${ROOT_ID} .toggle{width:42px;height:23px;border-radius:999px;background:#b84b43;position:relative;transition:.2s}
      #${ROOT_ID} .toggle:after{content:"";position:absolute;width:17px;height:17px;left:3px;top:3px;border-radius:50%;
        background:#fff;transition:.2s;box-shadow:0 1px 3px #0004}
      #${ROOT_ID} .toggle-wrap input:checked + .toggle{background:var(--verde)}
      #${ROOT_ID} .toggle-wrap input:checked + .toggle:after{transform:translateX(19px)}
      #${ROOT_ID} .toggle-texto{min-width:88px;font-weight:700;color:#9d3028}
      #${ROOT_ID} .toggle-wrap input:checked ~ .toggle-texto{color:var(--verde)}
      #${ROOT_ID} .modal-acoes{display:flex;justify-content:flex-end;gap:8px;padding:15px 22px;border-top:1px solid var(--borda);
        background:#fff;border-radius:0 0 12px 12px}
      #${ROOT_ID} .erro-campo{border-color:#b84b43!important;box-shadow:0 0 0 2px #b84b4322}
      @media(max-width:800px){#${ROOT_ID} .topo{flex-direction:column}#${ROOT_ID} .pagina{padding:14px}
        #${ROOT_ID} .criterio-topo{align-items:flex-start;flex-direction:column}}
    `;
  }

  function abrirControle() {
    if (document.getElementById(ROOT_ID)) return;
    const raiz = document.createElement("section");
    raiz.id = ROOT_ID;
    raiz.innerHTML = `
      <style>${css()}</style>
      <main class="pagina">
        <div class="topo"><div><h1>Avaliação de consultas</h1>
          <p class="sub">Avalie completude, suficiência, coerência e documentação. Os IDs são armazenados apenas na planilha.</p></div>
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
          <th>Médico Veterinário</th><th>Avaliação</th><th>Ações</th></tr></thead>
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
    raiz.addEventListener("change", tratarMudanca);
    renderizar();
  }

  function fecharControle() {
    document.getElementById(ROOT_ID)?.remove();
    avaliacaoEmEdicao = null;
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
    if (acao === "avaliar") abrirModalAvaliacao(acaoRegistro(evento));
    if (acao === "cancelar-avaliacao") fecharModalAvaliacao();
    if (acao === "salvar-avaliacao") salvarAvaliacao();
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

  function tratarMudanca(evento) {
    if (!evento.target.matches("[data-criterio-toggle]")) return;
    atualizarTextoToggle(evento.target);
  }

  function renderizar() {
    const corpo = document.querySelector(`#${ROOT_ID} #cpx-corpo`);
    if (!corpo) return;
    if (!registros.length) {
      corpo.innerHTML = `<tr><td colspan="6" class="vazio">Nenhum atendimento carregado. Escolha o período e clique em “Buscar no Ciplex”.</td></tr>`;
      atualizarVeterinarios();
      return;
    }

    corpo.innerHTML = registros.map(item => `
      <tr data-id="${escaparHtml(item.id)}">
        ${celulaNome(item, "cliente", "clienteUrl", "cliente")}
        ${celulaNome(item, "animal", "animalUrl", "animal")}
        <td><input data-campo="data" value="${escaparHtml(item.data)}" aria-label="Data"></td>
        <td><input data-campo="veterinario" value="${escaparHtml(item.veterinario)}" aria-label="Médico Veterinário"></td>
        <td>${resumoAvaliacao(item)}</td>
        <td><div class="acoes"><button class="laranja" data-acao="copiar">Copiar</button>
          <button class="perigo" data-acao="remover">Remover</button></div></td>
      </tr>`).join("");

    atualizarVeterinarios();
  }

  function resumoAvaliacao(item) {
    const pendencias = CRITERIOS.filter(({ chave }) => !item[chave].adequado).length;
    const classe = !item.avaliado ? "" : pendencias ? "erro" : "ok";
    const texto = !item.avaliado
      ? "Pendente de avaliação"
      : pendencias
        ? `${pendencias} ${pendencias === 1 ? "critério com pendência" : "critérios com pendência"}`
        : "Sem pendências";
    return `<div class="avaliacao-resumo"><span class="status ${classe}">${texto}</span>
      <button class="azul" data-acao="avaliar">${item.avaliado ? "Editar avaliação" : "Avaliar consulta"}</button></div>`;
  }

  function abrirModalAvaliacao(item) {
    if (!item) return;
    document.getElementById(MODAL_ID)?.remove();
    avaliacaoEmEdicao = item.id;
    const modal = document.createElement("div");
    modal.id = MODAL_ID;
    modal.className = "modal-fundo";
    modal.innerHTML = `<div class="cpx-modal-painel" role="dialog" aria-modal="true" aria-labelledby="cpx-modal-titulo">
      <div class="modal-topo"><div><h2 id="cpx-modal-titulo">Avaliação da consulta</h2>
        <p class="sub">${escaparHtml(item.animal)} — ${escaparHtml(item.cliente)} — ${escaparHtml(item.data)}</p></div>
        <button class="neutro" data-acao="cancelar-avaliacao">Fechar</button></div>
      <div class="modal-corpo">
        ${CRITERIOS.map(({ chave, rotulo }) => `
          <div class="criterio">
            <div class="criterio-topo"><span class="criterio-titulo">${rotulo}</span>
              <label class="toggle-wrap">
                <input type="checkbox" data-criterio-toggle="${chave}" ${item[chave].adequado ? "checked" : ""}>
                <span class="toggle" aria-hidden="true"></span>
                <span class="toggle-texto">${item[chave].adequado ? "Adequado" : "Com pendência"}</span>
              </label></div>
            <textarea data-criterio-comentario="${chave}" aria-label="Comentário de ${rotulo}"
              placeholder="Descreva a pendência ou registre um comentário, se necessário.">${escaparHtml(item[chave].comentario)}</textarea>
          </div>`).join("")}
        <label>Observações gerais
          <textarea data-observacoes-gerais placeholder="Observações que não pertencem a um critério específico.">${escaparHtml(item.observacoesGerais)}</textarea>
        </label>
      </div>
      <div class="modal-acoes"><button class="neutro" data-acao="cancelar-avaliacao">Cancelar</button>
        <button class="primario" data-acao="salvar-avaliacao">Salvar avaliação</button></div>
    </div>`;
    document.getElementById(ROOT_ID).appendChild(modal);
    modal.querySelector("textarea")?.focus();
  }

  function atualizarTextoToggle(input) {
    const texto = input.closest(".toggle-wrap")?.querySelector(".toggle-texto");
    if (texto) texto.textContent = input.checked ? "Adequado" : "Com pendência";
  }

  function salvarAvaliacao() {
    const modal = document.getElementById(MODAL_ID);
    const item = registros.find(registro => registro.id === avaliacaoEmEdicao);
    if (!modal || !item) return;

    let primeiroErro = null;
    CRITERIOS.forEach(({ chave }) => {
      const toggle = modal.querySelector(`[data-criterio-toggle="${chave}"]`);
      const comentario = modal.querySelector(`[data-criterio-comentario="${chave}"]`);
      comentario.classList.remove("erro-campo");
      if (!toggle.checked && !comentario.value.trim()) {
        comentario.classList.add("erro-campo");
        primeiroErro ||= comentario;
      }
    });

    if (primeiroErro) {
      primeiroErro.focus();
      return alert("Descreva a pendência de cada critério marcado como inadequado.");
    }

    CRITERIOS.forEach(({ chave }) => {
      item[chave] = {
        adequado: modal.querySelector(`[data-criterio-toggle="${chave}"]`).checked,
        comentario: modal.querySelector(`[data-criterio-comentario="${chave}"]`).value.trim()
      };
    });
    item.observacoesGerais = modal.querySelector("[data-observacoes-gerais]").value.trim();
    item.avaliado = true;
    persistir();
    fecharModalAvaliacao();
    renderizar();
    mostrarAviso("Avaliação salva!");
  }

  function fecharModalAvaliacao() {
    document.getElementById(MODAL_ID)?.remove();
    avaliacaoEmEdicao = null;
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

  function extrairIds(url) {
    const texto = String(url ?? "");
    const cliente = texto.match(/clientes\/exibir\/(\d+)/i)
      || texto.match(/[?&#]Cliente(?:\.id)?=(\d+)/i);
    const paciente = texto.match(/[?&#]Animal\.editar=(\d+)/i)
      || texto.match(/[?&#](?:Animal|Paciente)(?:\.id)?=(\d+)/i);
    return { clienteId: cliente?.[1] || "", pacienteId: paciente?.[1] || "" };
  }

  function atualizarVeterinarios() {
    const seletor = document.querySelector(`#${ROOT_ID} #cpx-veterinario`);
    if (!seletor) return;
    const anterior = seletor.value;
    const mapa = new Map();
    registros.forEach(item => {
      if (item.veterinario.trim()) mapa.set(normalizar(item.veterinario), item.veterinario.trim());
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
    if (registros.length && !confirm("A busca substituirá os registros atuais. Deseja continuar?")) return;
    raiz.classList.add("carregando");

    try {
      const periodo = `${dataBr(inicio)} - ${dataBr(fim)}`;
      const endpoint = `/sistema/relatorios_atendimento/exibir_atendimentos_realizados?${new URLSearchParams({
        "data[periodo]": periodo
      })}`;
      const resposta = await fetch(endpoint, {
        credentials: "include",
        headers: { "X-Requested-With": "XMLHttpRequest" }
      });
      if (!resposta.ok) throw new Error(`O Ciplex respondeu com o código ${resposta.status}.`);
      const texto = await resposta.text();
      if (/login|entrar no sistema/i.test(texto) && !/<table/i.test(texto)) {
        throw new Error("A sessão do Ciplex parece ter expirado.");
      }
      const importados = extrairAtendimentos(texto);
      registros = importados;
      persistir();
      renderizar();
      if (importados.length) {
        mostrarAviso(`${importados.length} atendimento${importados.length > 1 ? "s" : ""} carregado${importados.length > 1 ? "s" : ""}!`);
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
      const cabecalhos = [...elemento.querySelectorAll("thead th")].map(th => normalizar(th.textContent));
      return cabecalhos.includes("item") && cabecalhos.includes("animal");
    });
    if (!tabela) throw new Error("A tabela de atendimentos não foi encontrada na resposta do Ciplex.");

    return [...tabela.querySelectorAll("tbody tr")].map(linha => {
      const celulas = linha.querySelectorAll("td");
      if (celulas.length < 5) return null;
      const item = normalizar(celulas[3].textContent);
      if (!item.includes("consulta") && !item.includes("retorno")) return null;
      const clienteLink = celulas[1].querySelector("a");
      const animalLink = celulas[2].querySelector("a");
      const clienteUrl = clienteLink?.getAttribute("href") || "";
      const animalUrl = animalLink?.getAttribute("href") || "";
      const idsCliente = extrairIds(clienteUrl);
      const idsAnimal = extrairIds(animalUrl);
      return sanearRegistro({
        cliente: clienteLink?.textContent.trim() || celulas[1].textContent.trim(),
        animal: animalLink?.textContent.trim() || celulas[2].textContent.trim(),
        data: celulas[0].textContent.trim(),
        veterinario: celulas[4].textContent.trim(),
        clienteUrl,
        animalUrl,
        clienteId: idsCliente.clienteId || idsAnimal.clienteId,
        pacienteId: idsAnimal.pacienteId
      });
    }).filter(Boolean);
  }

  function limparControle() {
    if (registros.length && !confirm("Apagar todos os registros deste controle?")) return;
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

  function valorCriterio(item, chave) {
    if (!item.avaliado) return "Não avaliado";
    const criterio = item[chave];
    if (criterio.adequado && !criterio.comentario.trim()) return "Sem pendências";
    if (criterio.adequado) return `Adequado — ${criterio.comentario.trim()}`;
    return `Pendência — ${criterio.comentario.trim() || "sem descrição"}`;
  }

  function textoLinha(item) {
    const linhas = [
      `${item.animal.trim()} - ${item.cliente.trim()} - Consulta em ${item.data.trim()}`,
      "Avaliação:",
      ...CRITERIOS.map(({ chave, rotulo }) => `${rotulo}: ${valorCriterio(item, chave)}`)
    ];
    if (item.observacoesGerais.trim()) linhas.push(`Observações gerais: ${item.observacoesGerais.trim()}`);
    return linhas.join("\n");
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
    if (!nome) return alert("Selecione um médico veterinário.");
    const itens = registros.filter(item => normalizar(item.veterinario) === normalizar(nome));
    if (!itens.length) return alert("Não há pacientes associados a esse médico veterinário.");
    copiar(itens.map(textoLinha).join("\n\n"));
  }

  function copiarObservacoes() {
    const itens = registros.filter(item => item.observacoesGerais.trim());
    if (!itens.length) return alert("Não há observações gerais preenchidas para copiar.");
    copiar(itens.map(item =>
      `${item.animal.trim()} - ${item.cliente.trim()} - ${item.veterinario.trim()} - Consulta em ${item.data.trim()} - Observações gerais:\n${item.observacoesGerais.trim()}`
    ).join("\n\n"));
  }

  function salvarPlanilha() {
    const naoAvaliados = registros.filter(item => !item.avaliado).length;
    if (naoAvaliados && !confirm(
      `${naoAvaliados} consulta${naoAvaliados > 1 ? "s ainda não foram avaliadas" : " ainda não foi avaliada"}. ` +
      "Elas serão exportadas com o texto “Não avaliado”. Deseja continuar?"
    )) return;

    const linhas = registros.map(item => `
      <tr>
        <td class="id">${escaparHtml(item.clienteId)}</td>
        <td class="id">${escaparHtml(item.pacienteId)}</td>
        <td>${escaparHtml(item.cliente)}</td>
        <td>${escaparHtml(item.animal)}</td>
        <td>${escaparHtml(item.data)}</td>
        <td>${escaparHtml(item.veterinario)}</td>
        ${CRITERIOS.map(({ chave }) => `<td>${escaparHtml(valorCriterio(item, chave)).replace(/\n/g, "<br>")}</td>`).join("")}
        <td>${escaparHtml(item.observacoesGerais).replace(/\n/g, "<br>")}</td>
      </tr>`).join("");

    const conteudo = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><style>
  table{border-collapse:collapse;font-family:Arial}th{background:#0b4a3f;color:#fff}
  th,td{border:1px solid #c9cfcc;padding:8px;vertical-align:top}.id{mso-number-format:'\\@'}
  .avaliacao{width:300px}.obs{width:320px}
</style></head><body><table><thead><tr>
  <th>ID do cliente</th><th>ID do paciente</th><th>Cliente</th><th>Animal</th><th>Data</th><th>Médico Veterinário</th>
  ${CRITERIOS.map(({ rotulo }) => `<th class="avaliacao">${rotulo}</th>`).join("")}
  <th class="obs">Observações gerais</th>
</tr></thead><tbody>${linhas}</tbody></table></body></html>`;

    const blob = new Blob(["\uFEFF", conteudo], { type: "application/vnd.ms-excel;charset=utf-8" });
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
  new MutationObserver(adicionarBotaoAbertura).observe(document.documentElement, {
    childList: true,
    subtree: true
  });
})();
