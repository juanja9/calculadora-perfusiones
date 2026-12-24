// Prueba automática de la calculadora.
// Abre index.html en un navegador de tamaño móvil y comprueba los valores de referencia de CLAUDE.md.
// Uso: node tests/pruebas.js   (necesita Playwright; en GitHub lo instala el flujo .github/workflows/pruebas.yml)
const { chromium } = require('playwright');
const path = require('path');

const URL_APP = 'file://' + path.resolve(__dirname, '..', 'index.html');
const FARMACOS = ['na', 'vp', 'adr', 'at2', 'am', 'dob'];

// Valores de referencia a 70 kg con la dilución por defecto: [fármaco, dosis, ml/h esperados]
const REFERENCIA = [
  ['na', '0,1', '4,2'], ['vp', '0,03', '2,25'], ['adr', '0,1', '10,5'],
  ['at2', '20', '8,4'], ['am', '1', '70'], ['dob', '5', '4,2'],
];
// Aviso esperado para una dosis: info (neutro), ok (verde), warn (ámbar), bad (rojo)
const AVISOS_DOSIS = [
  ['na', '0,29', 'info'], ['na', '0,5', 'info'], ['na', '0,51', 'warn'], ['na', '1', 'warn'], ['na', '1,01', 'bad'],
  ['adr', '0,5', 'info'], ['adr', '0,51', 'warn'], ['adr', '1', 'warn'], ['adr', '1,01', 'bad'],
  ['vp', '0,03', 'ok'], ['vp', '0,031', 'warn'],
  ['at2', '40', 'ok'], ['at2', '41', 'warn'], ['at2', '80', 'warn'], ['at2', '81', 'bad'],
  ['am', '1', 'ok'], ['am', '1,1', 'warn'],
  ['dob', '10', 'ok'], ['dob', '10,1', 'warn'],
  ['vp', '0,04', 'warn'], ['vp', '0,041', 'bad'], ['am', '2', 'warn'], ['am', '2,1', 'bad'], ['dob', '15,1', 'warn'], ['dob', '19,9', 'warn'], ['dob', '20', 'bad'], ['dob', '20,1', 'bad'],
];
// Tope general de ritmo (aviso ámbar si > 100 ml/h o < 0,1 ml/h):
// [fármaco, peso, cantidad, volumen, modo, valor, cifra mostrada, aviso de ritmo (null = sin aviso), aviso de dosis]
const TOPE_RITMO = [
  ['na', '70', null, null, 'dose', '2,38', '99,96', null, 'bad'],
  ['na', '70', null, null, 'dose', '2,5', '105', 'warn', 'bad'],
  ['am', '100', null, null, 'dose', '1', '100', null, 'ok'],
  ['am', '150', null, null, 'dose', '1', '150', 'warn', 'info'],
  ['at2', '70', '2,5', '0,01', 'dose', '20', '< 0,01', 'warn', 'info'],
  ['vp', null, null, null, 'rate', '0,1', '0,001', null, 'warn'],
  ['vp', null, null, null, 'rate', '0,09', '0,001', 'warn', 'warn'],
  ['na', '70', null, null, 'rate', '101', '2,405', 'warn', 'bad'],
];
// Modo «ml/h → dosis»: [fármaco, peso, ml/h, dosis mostrada, aviso]. El aviso debe coincidir con la cifra mostrada.
const AVISOS_RITMO = [
  ['vp', null, '2,25', '0,03', 'ok'], ['vp', null, '0,75', '0,01', 'ok'], ['vp', null, '2,26', '0,03', 'warn'],
  ['na', '57', '34,2', '1', 'warn'], ['na', '57', '34,3', '1,003', 'bad'],
  ['na', '70', '21', '0,5', 'info'], ['na', '70', '42', '1', 'warn'],
  ['adr', '70', '52,5', '0,5', 'info'], ['at2', '70', '33,6', '80', 'warn'], ['at2', '70', '33,7', '80,238', 'bad'],
  ['dob', '70', '16,7', '19,881', 'warn'], ['dob', '70', '16,8', '20', 'bad'],
];
// Peso: [valor, ¿se puede calcular?, ¿aparece aviso de peso alto?]
const PESOS = [['', false, false], ['0', false, false], ['70', true, false], ['150', true, false],
  ['151', true, true], ['200', true, true], ['201', false, true]];

const fallos = [];
let comprobaciones = 0;
function comprobar(ok, texto) { comprobaciones++; if (!ok) fallos.push(texto); }

(async () => {
  // En GitHub se usa el Chrome que ya trae la máquina (NAVEGADOR=chrome); en local, el de Playwright
  const navegador = await chromium.launch(process.env.NAVEGADOR ? { channel: process.env.NAVEGADOR } : {});
  for (const tema of ['light', 'dark']) {
    const ctx = await navegador.newContext({ viewport: { width: 390, height: 844 }, colorScheme: tema });
    const p = await ctx.newPage();
    p.on('pageerror', e => fallos.push(`Error de la página (${tema}): ${e.message}`));
    // La página no debe pedir nada a servidores externos
    p.on('request', r => { if (/^https?:/.test(r.url())) fallos.push(`Petición externa (${tema}): ${r.url()}`); });
    await p.goto(URL_APP);

    const elegir = id => p.click(`#drugs button[data-id=${id}]`);
    const volver = async () => { await p.click('#back'); await p.waitForFunction(() => !document.getElementById('s1').hidden); };
    const boton = () => p.$eval('#go', e => ({ texto: e.textContent, bloqueado: e.disabled }));
    const desborde = () => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const aviso = () => p.$eval('.status.dosis', e => e.className.replace(/\b(status|enter|dosis)\b/g, '').trim());
    const avisoRitmo = () => p.$eval('#s2', e => { const r = e.querySelector('.status.ritmo'); return r ? r.className.replace(/\b(status|enter|ritmo)\b/g, '').trim() : null; });
    const cifra = () => p.$eval('#result .big', e => e.firstChild.textContent.trim());

    // 1. El peso empieza vacío y bloquea el cálculo, salvo en vasopresina
    comprobar(await p.inputValue('#weight') === '', `${tema}: el peso no empieza vacío`);
    comprobar((await boton()).bloqueado, `${tema}: se puede calcular sin peso`);
    await elegir('vp');
    comprobar(!(await boton()).bloqueado, `${tema}: la vasopresina pide peso`);
    await elegir('na');

    // 1a. La línea verde y el subtítulo de la cabecera ocupan una línea cada uno
    comprobar(await p.$$eval('.eyebrow, .sub', e => e.length === 2 && e.every(x => x.getBoundingClientRect().height < 25)), `${tema}: la cabecera ocupa más líneas de lo previsto`);

    // 1a2. En modo oscuro no hay bloques claros: la pestaña activa va en gris
    comprobar(await p.$eval('#m-dose', e => getComputedStyle(e).backgroundColor) === (tema === 'dark' ? 'rgb(72, 66, 63)' : 'rgb(32, 30, 29)'), `${tema}: color de la pestaña activa incorrecto`);

    // 1b. La dosis empieza vacía y no se muestra ningún ritmo hasta escribirla
    await p.fill('#weight', '70'); await p.click('#go');
    comprobar(await p.inputValue('#value') === '', `${tema}: la dosis no empieza vacía`);
    comprobar(await p.$('#result .big') === null, `${tema}: se muestra un resultado sin haber escrito la dosis`);
    comprobar(await p.$eval('#result', e => e.textContent) === 'Escribe la dosis o elige una de la tabla.', `${tema}: el hueco vacío no dice que falta la dosis`);
    await p.click('#m-rate');
    comprobar(await p.$eval('#result', e => e.textContent) === 'Escribe la velocidad de la bomba.', `${tema}: el hueco vacío no dice que falta la velocidad`);
    await p.click('#m-dose');
    await volver();

    // 2. Valores de referencia a 70 kg, sin desplazamiento horizontal
    await p.fill('#weight', '70');
    for (const [id, dosis, esperado] of REFERENCIA) {
      await elegir(id);
      comprobar(await desborde() <= 0, `${tema} ${id}: desplazamiento horizontal en la primera pantalla`);
      await p.click('#go'); await p.click('#m-dose'); await p.fill('#value', dosis);
      comprobar(await p.$$eval('#table tbody tr', e => e.every(x => getComputedStyle(x.lastElementChild, '::after').width === '7px')), `${tema} ${id}: hay filas de la tabla sin flecha`);
      comprobar(await p.$eval('.tablewrap', e => e.scrollWidth <= e.clientWidth), `${tema} ${id}: la tabla se desplaza en horizontal`);
      // Cada número lleva su unidad, y «Ritmo» y todos sus números empiezan en la misma vertical
      const tabla = await p.$eval('#table', e => {
        const izq = n => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect().left; };
        const filas = [...e.querySelectorAll('tbody tr')], x = [e.querySelector('th:last-child'), ...filas.map(f => f.cells[1])].map(izq);
        return { titulos: [...e.querySelectorAll('th')].map(h => h.textContent).join(' '), unidades: filas.map(f => [...f.querySelectorAll('.ud')].map(u => u.textContent).join(' ')), desvio: Math.max(...x) - Math.min(...x) };
      });
      const unidad = await p.$eval('#valueUnit', e => e.textContent);
      comprobar(tabla.titulos === 'Dosis Ritmo' && tabla.unidades.every(u => u === `${unidad} ml/h`), `${tema} ${id}: a la tabla le falta alguna unidad (${tabla.unidades})`);
      comprobar(tabla.desvio < 1, `${tema} ${id}: los números de ritmo no empiezan en la misma vertical que «Ritmo» (${tabla.desvio} px)`);
      const r = await cifra();
      comprobar(r === esperado, `${tema} ${id}: ${dosis} a 70 kg da ${r} ml/h y debería dar ${esperado}`);
      comprobar(await desborde() <= 0, `${tema} ${id}: desplazamiento horizontal en la pantalla de resultado`);
      await volver();
    }

    if (tema === 'light') {
      // 3. Avisos según la dosis
      for (const [id, dosis, esperado] of AVISOS_DOSIS) {
        await elegir(id); await p.click('#go'); await p.click('#m-dose'); await p.fill('#value', dosis);
        const a = await aviso();
        comprobar(a === esperado, `${id} ${dosis}: aviso «${a}» y debería ser «${esperado}»`);
        await volver();
      }
      // 4. Modo «ml/h → dosis»: cifra y aviso coherentes
      for (const [id, kg, ritmo, dosis, esperado] of AVISOS_RITMO) {
        await elegir(id); if (kg) await p.fill('#weight', kg);
        await p.click('#go'); await p.click('#m-rate'); await p.fill('#value', ritmo);
        const d = await cifra(), a = await aviso();
        comprobar(d === dosis, `${id} ${kg || '-'} kg ${ritmo} ml/h: muestra ${d} y debería mostrar ${dosis}`);
        comprobar(a === esperado, `${id} ${kg || '-'} kg ${ritmo} ml/h: aviso «${a}» y debería ser «${esperado}»`);
        await p.click('#m-dose'); await volver();
      }
      // 4b. Tope general de ritmo, con cada aviso junto al dato que lo provoca
      for (const [id, kg, cant, vol, modo, valor, muestra, esperadoR, esperadoD] of TOPE_RITMO) {
        await elegir(id); if (kg) await p.fill('#weight', kg);
        if (cant) { await p.fill('#amount', cant); await p.fill('#volume', vol); }
        await p.click('#go'); await p.click(modo === 'dose' ? '#m-dose' : '#m-rate'); await p.fill('#value', valor);
        const c = (await cifra()).replace(/\s/g, ' '), r = await avisoRitmo(), d = await aviso();
        // Pegado a la casilla: el ritmo en «ml/h → dosis» y los avisos ámbar o rojos de dosis en «Dosis → ml/h». El resto, bajo el número
        const sitio = tipo => p.$eval('#s2', (e, t) => {
          const s = e.querySelector('.status.' + t);
          if (!s) return null;
          if (s.closest('#valueMsg')) return 'casilla';
          return s.compareDocumentPosition(e.querySelector('#result .main')) & Node.DOCUMENT_POSITION_PRECEDING ? 'bajo el número' : 'encima del número';
        }, tipo);
        const sitioR = await sitio('ritmo'), sitioD = await sitio('dosis');
        const debeR = esperadoR === null ? null : modo === 'rate' ? 'casilla' : 'bajo el número';
        const debeD = modo === 'dose' && ['warn', 'bad'].includes(esperadoD) ? 'casilla' : 'bajo el número';
        const caso = `${id} ${kg || '-'} kg ${valor} (${modo})`;
        comprobar(c === muestra, `${caso}: muestra ${c} y debería mostrar ${muestra}`);
        comprobar(r === esperadoR, `${caso}: aviso de ritmo «${r}» y debería ser «${esperadoR}»`);
        comprobar(d === esperadoD, `${caso}: aviso de dosis «${d}» y debería ser «${esperadoD}»`);
        comprobar(sitioR === debeR, `${caso}: el aviso de ritmo está en «${sitioR}» y debería estar en «${debeR}»`);
        comprobar(sitioD === debeD, `${caso}: el aviso de dosis está en «${sitioD}» y debería estar en «${debeD}»`);
        await p.fill('#value', '');
        comprobar(await p.$('#s2 .status') === null, `${caso}: queda un aviso al borrar el valor`);
        await p.click('#m-dose'); await volver();
        if (cant) { await elegir('na'); await elegir(id); }
      }
      await p.fill('#weight', '70');
      // 5. Límites de peso
      await elegir('na');
      for (const [kg, calcula, avisa] of PESOS) {
        await p.fill('#weight', kg);
        comprobar((await boton()).bloqueado === !calcula, `peso «${kg}»: ${calcula ? 'debería dejar calcular' : 'debería bloquear'}`);
        comprobar(await p.$eval('#wErr', e => !e.hidden) === avisa, `peso «${kg}»: aviso de peso alto incorrecto`);
        if (avisa) comprobar(await p.$eval('#wErr', e => e.classList.contains('max')) === (Number(kg) > 200), `peso «${kg}»: el aviso debe ser ámbar hasta 200 kg y rojo por encima`);
      }
      // 6. Con más de 150 kg el resultado lleva un aviso ámbar de peso
      await p.fill('#weight', '160'); await p.click('#go'); await p.fill('#value', '0,1');
      comprobar(await p.$$eval('#result .status.warn', e => e.some(x => x.textContent.includes('Peso de 160 kg'))), 'peso 160 kg: falta el aviso ámbar en el resultado');
      await volver(); await p.fill('#weight', '70');
      // 6b. Al cambiar de fármaco se vuelve a «Dosis → ml/h»; si solo se cambia el peso, el modo se conserva
      await elegir('na'); await p.click('#go'); await p.click('#m-rate'); await volver();
      await p.fill('#weight', '80'); await p.click('#go');
      comprobar(await p.getAttribute('#m-rate', 'aria-pressed') === 'true', 'el modo cambia sin haber cambiado de fármaco');
      await volver(); await elegir('adr'); await p.click('#go');
      comprobar(await p.getAttribute('#m-dose', 'aria-pressed') === 'true', 'al cambiar de fármaco no se vuelve a «Dosis → ml/h»');
      comprobar(await p.$eval('#result .k', e => e.textContent) === 'Programar la bomba a', 'al cambiar de fármaco el resultado no es un ritmo en ml/h');
      // 6c. Las filas de la tabla se pueden usar con el teclado
      await p.focus('#table tbody tr:nth-child(4)'); await p.keyboard.press('Enter');
      comprobar(await p.inputValue('#value') === '0,1' && await cifra() === '12', 'la fila de la tabla no responde al teclado');
      await volver(); await p.fill('#weight', '70'); await elegir('na');
      // 6c2. La tabla de dobutamina llega a 20 µg/kg/min y esa fila da 16,8 ml/h a 70 kg, en rojo
      await elegir('dob'); await p.click('#go'); await p.click('#table tbody tr:last-child');
      comprobar(await p.inputValue('#value') === '20' && await cifra() === '16,8' && await aviso() === 'bad', 'dobutamina: la última fila debería ser 20 µg/kg/min, 16,8 ml/h a 70 kg y en rojo');
      await volver(); await elegir('na');
      // 6d. Botones y filas con al menos 44 px de alto para el dedo
      await p.click('#go');
      comprobar(await p.$$eval('#back, #table tbody tr, .tabs button', e => e.every(x => x.getBoundingClientRect().height >= 44)), 'hay botones o filas de menos de 44 px de alto');
      await volver();
      // 6e. Un punto de miles (1.000) no se interpreta como 1: la casilla avisa y no se calcula
      await elegir('na'); await p.fill('#weight', '70');
      await p.fill('#volume', '1.000');
      comprobar(await p.$eval('#conc', e => e.textContent.includes('5 µg/ml')), 'volumen «1.000» con 5 mg: debería leerse como 1000 ml (5 µg/ml)');
      await p.fill('#amount', '1.000');
      comprobar((await boton()).bloqueado, 'cantidad «1.000»: deja calcular');
      comprobar(await p.$eval('#amountErr', e => !e.hidden && e.textContent.startsWith('Revisa la cantidad indicada')), 'cantidad «1.000»: falta el aviso en la casilla');
      await p.fill('#amount', '5'); await p.fill('#volume', '50');
      comprobar(await p.$eval('#amountErr', e => e.hidden), 'cantidad corregida: el aviso no desaparece');
      await p.fill('#weight', '1.070');
      comprobar((await boton()).bloqueado && await p.$eval('#weightErr', e => !e.hidden), 'peso «1.070»: no avisa o deja calcular');
      await p.fill('#weight', '70'); await p.click('#go'); await p.click('#m-dose');
      await p.fill('#value', '1.000');
      comprobar(await p.$('#result .big') === null && await p.$eval('#valueErr', e => !e.hidden && e.textContent.startsWith('Revisa la dosis indicada')), 'dosis «1.000»: no avisa o muestra un resultado');
      await p.fill('#value', '0.5');
      comprobar(await p.$eval('#valueErr', e => e.hidden) && await cifra() === '21', 'dosis «0.5»: debería leerse como 0,5 y dar 21 ml/h');
      await volver();
      // 6g. En la primera pantalla, un dato que no es un número mayor que 0 se marca en su casilla y el botón lo nombra. Vacía no es un error
      const casilla = id => p.$eval('#' + id, e => ({ mal: e.parentNode.classList.contains('bad') && e.getAttribute('aria-invalid') === 'true', texto: document.getElementById(e.id + 'Err').textContent, valor: e.value }));
      const salir = () => p.evaluate(() => document.activeElement.blur());
      for (const [id, bueno, nombre] of [['amount', '5', 'Revisa la cantidad'], ['volume', '50', 'Revisa el volumen'], ['weight', '70', 'Revisa el peso']]) {
        for (const malo of ['0', '0,0', 'abc', '-70', '70lb']) {
          await p.fill('#' + id, malo); await salir();
          const c = await casilla(id), b = await boton();
          comprobar(c.mal && c.texto === 'Escribe un número mayor que 0.', `${id} «${malo}»: la casilla no se marca`);
          comprobar(b.bloqueado && b.texto === nombre, `${id} «${malo}»: el botón dice «${b.texto}» y debería decir «${nombre}»`);
        }
        await p.fill('#' + id, '0');
        comprobar(!(await casilla(id)).mal && (await boton()).bloqueado, `${id} «0» mientras se escribe: no debe marcarse, ni dejar calcular`);
        await p.fill('#' + id, ''); await salir();
        comprobar(!(await casilla(id)).mal && (await boton()).bloqueado, `${id} vacío: no debe marcarse, ni dejar calcular`);
        await p.fill('#' + id, bueno); await salir();
        comprobar(!(await casilla(id)).mal && !(await boton()).bloqueado, `${id} corregido: sigue marcado o bloqueado`);
      }
      await p.fill('#weight', '1.070');
      comprobar((await boton()).texto === 'Revisa el peso', 'peso «1.070»: el botón no pide revisar el peso');
      await p.fill('#weight', '201');
      comprobar((await casilla('weight')).mal && (await boton()).texto === 'Peso máximo 200 kg', 'peso 201 kg: falta el borde rojo o cambia el botón');
      await elegir('vp');
      comprobar(!(await boton()).bloqueado, 'vasopresina: un peso no válido no debe bloquear');
      await elegir('na');
      // 6h. «70kg» se lee como 70 y se quita la unidad repetida, sin avisos mientras se escribe
      for (const texto of ['70kg', '70 kg', '70 KG', '70,5 kg', '1.070 kg', '210kg']) {
        await p.fill('#weight', ''); await p.focus('#weight');
        let marcado = false;
        for (const t of texto) { await p.keyboard.type(t); if (t.toLowerCase() === 'k') marcado = (await casilla('weight')).texto === 'Escribe un número mayor que 0.'; }
        const esperado = texto.replace(/\s*kg/i, '');
        comprobar(!marcado && (await casilla('weight')).valor === esperado, `peso «${texto}»: debería quedar en «${esperado}» sin avisar mientras se escribe`);
        comprobar((await boton()).bloqueado === ['1.070', '210'].includes(esperado), `peso «${texto}»: bloqueo incorrecto`);
      }
      await p.fill('#weight', '70kg'); await p.click('#go'); await p.fill('#value', '0,1');
      comprobar(await cifra() === '4,2', 'peso «70kg» pegado: 0,1 de noradrenalina debería dar 4,2 ml/h');
      await volver();
      // 6f. Con la dilución modificada no se muestra la preparación, solo lo que sigue valiendo; al volver a la de defecto, reaparece
      for (const id of FARMACOS) {
        await elegir(id);
        const prep = () => p.$eval('#prep', e => e.hidden ? '' : e.textContent);
        const original = await prep();
        comprobar(/^Preparación (del protocolo|por defecto): /.test(original), `${id}: falta la preparación con la dilución por defecto`);
        if (id === 'na') comprobar(await p.$eval('#prep b', e => e.textContent === 'Dosis expresada en noradrenalina base: 1 mg de base equivale a 2 mg de bitartrato.' && e.getBoundingClientRect().top >= e.previousElementSibling.getBoundingClientRect().bottom), 'na: la equivalencia base-bitartrato no está en línea aparte');
        await p.fill('#volume', '75');
        const esperado = { na: 'Dosis expresada en noradrenalina base: 1 mg de base equivale a 2 mg de bitartrato.', am: 'Usa suero glucosado 5 % (el cloruro reduce su solubilidad).' }[id] || '';
        const modificada = await prep();
        comprobar(modificada === esperado, `${id}: con la dilución modificada muestra «${modificada}» y debería mostrar «${esperado}»`);
        // El enlace responde en 44 px de alto y todo el recuadro queda alineado a la izquierda
        const enlace = await p.$eval('#resetDil', e => {
          e.scrollIntoView({ block: 'center' });
          const r = e.getBoundingClientRect(), y = (r.top + r.bottom) / 2, toca = d => document.elementFromPoint(r.left + 5, y + d) === e;
          const t = document.querySelector('#conc .tag.mod');
          return { alto: toca(-21) && toca(21), alineado: t.getBoundingClientRect().left + parseFloat(getComputedStyle(t).paddingLeft) === r.left };
        });
        comprobar(enlace.alto, `${id}: el enlace para volver a la dilución tiene menos de 44 px de zona de toque`);
        comprobar(enlace.alineado, `${id}: «Dilución modificada» no está alineada con el enlace`);
        await p.click('#resetDil');
        comprobar(await prep() === original, `${id}: la preparación no vuelve al recuperar la dilución por defecto`);
      }
      await elegir('na');
      // 7. «Cambiar» vuelve a la primera pantalla al primer toque aunque la dirección lleve #calculo
      const q = await ctx.newPage();
      await q.goto(URL_APP + '#calculo'); await q.fill('#weight', '70'); await q.click('#go'); await q.click('#back');
      await q.waitForTimeout(300);
      comprobar(await q.$eval('#s1', e => !e.hidden), '«Cambiar» no vuelve a la primera pantalla al primer toque');
      await q.close();
    }
    comprobar(await p.evaluate(() => document.fonts.ready.then(() => document.fonts.check('800 28px Archivo') && [...document.fonts].some(f => f.family.replace(/"/g, '') === 'Archivo' && f.status === 'loaded'))), `${tema}: la tipografía Archivo incrustada no se ha cargado`);
    comprobar(FARMACOS.length === await p.$$eval('#drugs button', b => b.length), `${tema}: ha cambiado el número de fármacos`);
    await ctx.close();
  }
  await navegador.close();

  if (fallos.length) {
    console.error(`FALLAN ${fallos.length} de ${comprobaciones} comprobaciones:`);
    fallos.forEach(f => console.error(' - ' + f));
    process.exit(1);
  }
  console.log(`Correcto: ${comprobaciones} comprobaciones superadas.`);
})().catch(e => { console.error('La prueba no ha podido ejecutarse:', e); process.exit(1); });
