// public/main/js/main.js
// Interactividad de la landing: menú móvil + controles del carrusel de fotos.
// (El formulario de contacto se retiró de esta página — "Todo lo que
// necesitas saber" ya cubre dirección/teléfono/IG; si más adelante quieren
// un formulario, tiene sentido vivir en una página de Contacto aparte.)

const anioEl = document.getElementById('anio');
if (anioEl) anioEl.textContent = new Date().getFullYear();

const navToggle = document.getElementById('navToggle');
const nav = document.getElementById('nav');
if (navToggle && nav) {
  navToggle.addEventListener('click', () => {
    const abierto = nav.classList.toggle('is-open');
    navToggle.setAttribute('aria-expanded', String(abierto));
  });
  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => nav.classList.remove('is-open'));
  });
}

// ---------------------------------------------------------------------------
// Carrusel de fotos (landing)
// ---------------------------------------------------------------------------
const carruselTrack = document.getElementById('carruselTrack');
const carruselPrev = document.getElementById('carruselPrev');
const carruselNext = document.getElementById('carruselNext');
if (carruselTrack && carruselPrev && carruselNext) {
  carruselPrev.addEventListener('click', () => carruselTrack.scrollBy({ left: -260, behavior: 'smooth' }));
  carruselNext.addEventListener('click', () => carruselTrack.scrollBy({ left: 260, behavior: 'smooth' }));
}
