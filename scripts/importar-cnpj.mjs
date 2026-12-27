#!/usr/bin/env node
/**
 * Importa estabelecimentos ativos da Receita Federal para public.prospects.
 * Por padrão só faz prévia. A gravação exige --gravar e .cnpj-import.local.
 */

import { createReadStream, readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TAMANHO_LOTE = 500

function falhar(mensagem) {
  console.error(`\n  Erro: ${mensagem}\n`)
  process.exit(1)
}

function argumentos(argv) {
  const resultado = { estabelecimentos: [], cnae: [], uf: [], municipio: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const chave = argv[i]
    if (chave === '--ajuda' || chave === '-h') resultado.ajuda = true
    else if (chave === '--gravar') resultado.gravar = true
    else if (['--estabelecimentos', '--municipios', '--referencia', '--cnae', '--uf', '--municipio', '--limite'].includes(chave)) {
      const valor = argv[++i]
      if (!valor || valor.startsWith('--')) falhar(`faltou o valor de ${chave}.`)
      const nome = chave.slice(2)
      if (nome === 'estabelecimentos') resultado.estabelecimentos.push(valor)
      else if (['cnae', 'uf', 'municipio'].includes(nome)) resultado[nome].push(...valor.split(',').map((x) => x.trim()).filter(Boolean))
      else resultado[nome] = valor
    } else falhar(`opção desconhecida: ${chave}. Use --ajuda para ver as opções.`)
  }
  return resultado
}

function ajuda() {
  console.log(`Uso:
  npm run cnpj:importar -- --estabelecimentos <pasta-com-CSV-ou-arquivo> --municipios <Municipios.csv>
    --referencia AAAA-MM (--cnae CODIGO[,CODIGO] | --municipio CODIGO[,NOME]) [--uf CE]
    [--limite N] [--gravar]

Sem --gravar, o script só conta e mostra uma prévia agregada. --limite limita
as primeiras empresas elegíveis processadas. Para gravar, crie
.cnpj-import.local na raiz com SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.

Exemplo de prévia:
  npm run cnpj:importar -- --estabelecimentos ./dados/2026-12/estabelecimentos-extraidos
    --municipios ./dados/F.K03200$Z.D60113.MUNICCSV --referencia 2026-12
    --cnae 9602501 --uf CE --municipio 1389

Arquivos e códigos devem seguir o leiaute oficial vigente da Receita Federal.
O código de município informado é o da própria Receita.`)
}

function lerLocal(caminho) {
  if (!existsSync(caminho)) return null
  const valores = {}
  for (const linha of readFileSync(caminho, 'utf8').split(/\r?\n/)) {
    const corte = linha.indexOf('=')
    if (corte < 1 || linha.trimStart().startsWith('#')) continue
    valores[linha.slice(0, corte).trim()] = linha.slice(corte + 1).trim()
  }
  return valores
}

function aparar(valor) {
  return String(valor ?? '').trim()
}

function chaveNome(valor) {
  return aparar(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ')
}

async function* linhas(caminho) {
  // Parser em fluxo do CSV oficial (;, sem cabeçalho, Latin-1). Mantém só a
  // linha atual na memória e aceita aspas escapadas e quebras dentro de campo.
  let campos = []
  let campo = ''
  let aspas = false
  let aspasPendentes = false
  let inicio = true
  let primeiro = true
  for await (const trecho of createReadStream(caminho, { encoding: 'latin1' })) {
    let inicioTrecho = 0
    if (aspasPendentes) {
      aspasPendentes = false
      if (trecho[0] === '"') { campo += '"'; inicioTrecho = 1 }
      else aspas = false
    }
    for (let i = inicioTrecho; i < trecho.length; i += 1) {
      const caractere = trecho[i]
      if (primeiro) {
        primeiro = false
        if (caractere === '\uFEFF') continue
      }
      if (aspas) {
        if (caractere === '"' && i + 1 === trecho.length) aspasPendentes = true
        else if (caractere === '"' && trecho[i + 1] === '"') { campo += '"'; i += 1 }
        else if (caractere === '"') aspas = false
        else campo += caractere
        continue
      }
      if (caractere === '"' && inicio) { aspas = true; inicio = false }
      else if (caractere === ';') { campos.push(campo); campo = ''; inicio = true }
      else if (caractere === '\n' || caractere === '\r') {
        if (caractere === '\r' && trecho[i + 1] === '\n') i += 1
        campos.push(campo)
        if (campos.some((valor) => valor !== '')) yield campos
        campos = []; campo = ''; inicio = true
      } else { campo += caractere; inicio = false }
    }
  }
  if (aspasPendentes) { aspasPendentes = false; aspas = false }
  if (aspas) throw new Error('CSV terminou dentro de um campo entre aspas.')
  if (campo.length || campos.length) {
    campos.push(campo)
    if (campos.some((valor) => valor !== '')) yield campos
  }
}

function cnaeNormalizado(valor) {
  return aparar(valor).replace(/\D/g, '')
}

function emailPareceValido(valor) {
  return valor.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(valor)
}

async function carregarMunicipios(caminho) {
  const porCodigo = new Map()
  const porNome = new Map()
  for await (const registro of linhas(caminho)) {
    if (registro.length < 2) continue
    const codigo = aparar(registro[0]).replace(/^0+(?=\d)/, '')
    const nome = aparar(registro[1])
    if (!codigo || !nome) continue
    porCodigo.set(codigo, nome)
    const chave = chaveNome(nome)
    porNome.set(chave, [...(porNome.get(chave) ?? []), codigo])
  }
  if (!porCodigo.size) falhar(`não encontrei municípios válidos em ${basename(caminho)}.`)
  return { porCodigo, porNome }
}

function validar(cfg) {
  if (cfg.ajuda) { ajuda(); process.exit(0) }
  if (!cfg.estabelecimentos.length) falhar('informe --estabelecimentos com o caminho de um CSV ou de uma pasta com os CSVs extraídos.')
  for (const campo of ['municipios', 'referencia']) if (!cfg[campo]) falhar(`informe --${campo}.`)
  if (!/^[0-9]{4}-[0-9]{2}$/.test(cfg.referencia) || Number(cfg.referencia.slice(5)) > 12 || cfg.referencia.endsWith('-00')) {
    falhar('--referencia deve estar no formato AAAA-MM, por exemplo 2026-12.')
  }
  if (!cfg.cnae.length && !cfg.municipio.length) falhar('informe pelo menos um filtro --cnae ou --municipio para evitar uma importação ampla.')
  cfg.cnae = cfg.cnae.map(cnaeNormalizado)
  cfg.uf = cfg.uf.map((x) => x.toUpperCase())
  cfg.limite = cfg.limite ? Number(cfg.limite) : Infinity
  if (!(cfg.limite > 0)) falhar('--limite deve ser um número maior que zero.')
  cfg.estabelecimentos = cfg.estabelecimentos.map((caminho) => resolve(RAIZ, caminho))
  const arquivosEstabelecimentos = []
  for (const caminho of cfg.estabelecimentos) {
    if (!existsSync(caminho)) falhar(`caminho não encontrado: ${caminho}.`)
    if (statSync(caminho).isDirectory()) {
      for (const item of readdirSync(caminho).sort()) {
        const arquivo = resolve(caminho, item)
        if (statSync(arquivo).isFile() && /ESTABELE/i.test(item) && !/\.zip$/i.test(item)) arquivosEstabelecimentos.push(arquivo)
      }
    } else arquivosEstabelecimentos.push(caminho)
  }
  cfg.estabelecimentos = [...new Set(arquivosEstabelecimentos)]
  if (!cfg.estabelecimentos.length) falhar('não encontrei CSVs extraídos de Estabelecimentos no caminho informado.')
  cfg.municipios = resolve(RAIZ, cfg.municipios)
  if (!existsSync(cfg.municipios) || !statSync(cfg.municipios).isFile()) falhar(`arquivo não encontrado: ${cfg.municipios}.`)
}

async function main() {
  const cfg = argumentos(process.argv.slice(2))
  validar(cfg)

  const municipios = await carregarMunicipios(cfg.municipios)
  const codigosMunicipio = new Set()
  for (const filtro of cfg.municipio) {
    const codigo = filtro.replace(/^0+(?=\d)/, '')
    if (municipios.porCodigo.has(codigo)) codigosMunicipio.add(codigo)
    else {
      const encontrados = municipios.porNome.get(chaveNome(filtro)) ?? []
      if (!encontrados.length) falhar(`município não encontrado no arquivo da Receita: ${filtro}.`)
      if (encontrados.length > 1 && !cfg.uf.length) falhar(`o município ${filtro} aparece em mais de uma UF; informe --uf.`)
      encontrados.forEach((item) => codigosMunicipio.add(item))
    }
  }

  const contagem = { linhas: 0, ativas: 0, filtros: 0, semEmail: 0, emailInvalido: 0, elegiveis: 0, gravadas: 0, falhas: 0 }
  let lote = []
  let finalizou = false
  let cliente

  async function gravarLote() {
    if (!cfg.gravar || !lote.length) { lote = []; return }
    const { error, data } = await cliente.from('prospects').upsert(lote, { onConflict: 'cnpj', ignoreDuplicates: false }).select('id')
    if (error) {
      contagem.falhas += lote.length
      console.error(`Falha ao gravar lote (${lote.length} linhas): ${error.message}`)
    } else contagem.gravadas += data?.length ?? lote.length
    lote = []
  }

  if (cfg.gravar) {
    const local = lerLocal(resolve(RAIZ, '.cnpj-import.local'))
    if (!local?.SUPABASE_URL || !local?.SUPABASE_SERVICE_ROLE_KEY) {
      falhar('para gravar, configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY em .cnpj-import.local. Não cole a chave no terminal nem no chat.')
    }
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(local.SUPABASE_URL)) falhar('SUPABASE_URL inválida em .cnpj-import.local.')
    cliente = createClient(local.SUPABASE_URL, local.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  }

  for (const arquivo of cfg.estabelecimentos) {
    for await (const row of linhas(arquivo)) {
    contagem.linhas += 1
    if (row.length < 28) { contagem.filtros += 1; continue }

    const uf = aparar(row[19]).toUpperCase()
    const municipioCodigo = aparar(row[20]).replace(/^0+(?=\d)/, '')
    const cnaePrincipal = cnaeNormalizado(row[11])
    const cnaesSecundarios = aparar(row[12]).split(',').map(cnaeNormalizado).filter(Boolean)
    const basico = aparar(row[0]).toUpperCase().padStart(8, '0')
    const ordem = aparar(row[1]).padStart(4, '0')
    const digitos = aparar(row[2]).padStart(2, '0')
    const cnpj = `${basico}${ordem}${digitos}`
    const email = aparar(row[27]).toLowerCase()
    const cnaeOk = !cfg.cnae.length || cfg.cnae.some((codigo) => cnaePrincipal === codigo || cnaesSecundarios.includes(codigo))
    const municipioOk = !codigosMunicipio.size || codigosMunicipio.has(municipioCodigo)
    const ufOk = !cfg.uf.length || cfg.uf.includes(uf)
    if (!['02', '2'].includes(aparar(row[5])) || !cnaeOk || !municipioOk || !ufOk) { contagem.filtros += 1; continue }
    contagem.ativas += 1
    if (!email) { contagem.semEmail += 1; continue }
    if (!emailPareceValido(email)) { contagem.emailInvalido += 1; continue }
    if (!/^[A-Z0-9]{14}$/.test(cnpj)) { contagem.filtros += 1; continue }
    contagem.elegiveis += 1

    const nome = aparar(row[4])
    lote.push({
      cnpj,
      nome: nome || cnpj,
      cnae_principal: cnaePrincipal,
      cnaes_secundarios: cnaesSecundarios.join(','),
      uf,
      municipio_codigo: municipioCodigo,
      municipio: municipios.porCodigo.get(municipioCodigo) ?? '',
      email,
      origem: 'Receita Federal — dados abertos do CNPJ',
      referencia_dados: cfg.referencia,
    })
    if (lote.length >= TAMANHO_LOTE) await gravarLote()
      if (contagem.elegiveis >= cfg.limite) { finalizou = true; break }
    }
    if (finalizou) break
  }
  await gravarLote()

  console.log(`\n${cfg.gravar ? 'Importação concluída' : 'Prévia concluída'}${finalizou ? ' (limite atingido)' : ''}:`)
  console.log(`  Linhas lidas: ${contagem.linhas}`)
  console.log(`  Ativas nos filtros geográficos/CNAE: ${contagem.ativas}`)
  console.log(`  Excluídas pelos filtros ou formato: ${contagem.filtros}`)
  console.log(`  Sem e-mail: ${contagem.semEmail}`)
  console.log(`  E-mail com formato inválido: ${contagem.emailInvalido}`)
  console.log(`  Elegíveis: ${contagem.elegiveis}`)
  if (cfg.gravar) console.log(`  Upsert concluído: ${contagem.gravadas}; linhas com falha: ${contagem.falhas}`)
  else console.log('  Nenhuma linha foi gravada. Acrescente --gravar para importar.')
  if (contagem.falhas) process.exitCode = 1
}

main().catch((erro) => {
  console.error(`\nImportação interrompida: ${erro?.message ?? 'erro desconhecido'}`)
  process.exitCode = 1
})
