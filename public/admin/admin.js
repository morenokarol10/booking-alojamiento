const API = '/api/v1';
const TYPE_LABELS = {
  hotel: 'Hotel',
  departamento: 'Departamento',
  villa: 'Villa',
};
const STATUS_LABELS = {
  pendiente: 'Pendiente',
  confirmada: 'Confirmada',
  cancelada: 'Cancelada',
};
const INTEGRATION_STATUS_LABELS = {
  PENDING: 'Integración pendiente',
  CONFIRMED: 'Confirmada en Booking',
  CANCELLED: 'Cancelada en Booking',
  CHECKED_IN: 'Check-in registrado',
  CHECKED_OUT: 'Check-out registrado',
};
const ROOM_STATUS_LABELS = {
  DISPONIBLE: 'Limpia y disponible',
  RESERVADA: 'Reservada',
  OCUPADA: 'Ocupada',
  LIMPIEZA: 'En limpieza',
};
const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=240&q=75';

const listingBody = document.querySelector('#listing-table-body');
const bookingBody = document.querySelector('#booking-table-body');
const eventBody = document.querySelector('#event-table-body');
const listingModal = document.querySelector('#listing-modal');
const listingForm = document.querySelector('#listing-form');
const deleteDialog = document.querySelector('#delete-dialog');
const toast = document.querySelector('#admin-toast');
let listings = [];
let pendingDelete = null;
let toastTimeout;
let currentUser = null;
let bookingsLoading = false;

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });
}

function formatMoney(value, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function formatDate(value, withTime = false) {
  if (!value) return '—';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return escapeHtml(value);
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date);
}

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.hidden = false;
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => {
    toast.hidden = true;
  }, 5000);
}

async function apiRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(window.BookingAuth.token()
          ? { Authorization: `Bearer ${window.BookingAuth.token()}` }
          : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error(
      'No se pudo conectar con el servidor. Comprueba la conexión e inténtalo de nuevo.',
    );
  }

  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    window.BookingAuth.clearSession();
    window.BookingAuth.goToLogin('/admin/');
    throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
  }
  if (response.status === 403) {
    window.location.assign('/marketplace/?accessDenied=admin');
    throw new Error('Esta cuenta no tiene permisos de administrador.');
  }
  if (!response.ok) {
    const message = body?.message;
    throw new Error(
      Array.isArray(message)
        ? message.join(' ')
        : message || `La solicitud falló (${response.status}).`,
    );
  }
  return body;
}

function setLoadingRow(target, colspan, message) {
  target.innerHTML = `<tr><td colspan="${colspan}" class="loading-cell">${escapeHtml(message)}</td></tr>`;
}

function showSectionError(selector, message) {
  const error = document.querySelector(selector);
  error.textContent = message;
  error.hidden = false;
}

// ---- Actualización en vivo ----
// Cada carga acepta { silent: true }: no muestra "Cargando…", conserva los
// datos si falla y solo vuelve a pintar la tabla cuando algo cambió.
function isSilent(options) {
  return options?.silent === true;
}
const liveSignatures = {};
function hasChanged(key, data) {
  const signature = JSON.stringify(data);
  if (liveSignatures[key] === signature) return false;
  liveSignatures[key] = signature;
  return true;
}

let listingsSeq = 0;
async function loadListings(options) {
  const silent = isSilent(options);
  const seq = ++listingsSeq;
  const error = document.querySelector('#listing-error');
  if (!silent) {
    error.hidden = true;
    setLoadingRow(listingBody, 7, 'Cargando alojamientos…');
  }
  try {
    const result = await apiRequest('/alojamientos');
    const nextListings = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(nextListings)) {
      throw new Error('La API devolvió una lista de alojamientos no válida.');
    }
    if (seq !== listingsSeq) return true;
    error.hidden = true;
    if (!hasChanged('listings', nextListings) && silent) return true;
    listings = nextListings;
    document.querySelector('#stat-listings').textContent = String(
      listings.length,
    );
    document.querySelector('#nav-listing-count').textContent = String(
      listings.length,
    );
    renderListings();
    return true;
  } catch (requestError) {
    if (seq !== listingsSeq) return false;
    if (silent) {
      showSectionError('#listing-error', requestError.message);
      return false;
    }
    liveSignatures.listings = undefined;
    listings = [];
    setLoadingRow(listingBody, 7, 'No se pudieron cargar los alojamientos.');
    document.querySelector('#stat-listings').textContent = '—';
    document.querySelector('#nav-listing-count').textContent = '—';
    showSectionError('#listing-error', requestError.message);
    return false;
  }
}

function renderListings() {
  const query = document
    .querySelector('#listing-search')
    .value.trim()
    .toLocaleLowerCase('es');
  const visibleListings = listings.filter((listing) =>
    `${listing.nombre} ${listing.ciudad} ${listing.tipo}`
      .toLocaleLowerCase('es')
      .includes(query),
  );
  document.querySelector('#listing-table-count').textContent =
    `${visibleListings.length} de ${listings.length} ${listings.length === 1 ? 'alojamiento' : 'alojamientos'}`;

  if (!visibleListings.length) {
    setLoadingRow(
      listingBody,
      7,
      listings.length
        ? 'No hay alojamientos que coincidan con la búsqueda.'
        : 'Aún no hay alojamientos registrados.',
    );
    return;
  }

  listingBody.innerHTML = visibleListings
    .map(
      (listing) => `
        <tr>
          <td>
            <div class="listing-cell">
              <img class="listing-thumb" src="${escapeHtml(listing.imagenes?.[0] || FALLBACK_IMAGE)}" alt="" loading="lazy" />
              <span><strong title="${escapeHtml(listing.nombre)}">${escapeHtml(listing.nombre)}</strong><small>ID · ${escapeHtml(String(listing.id || '').slice(0, 8))}</small></span>
            </div>
          </td>
          <td><span class="type-badge">${escapeHtml(TYPE_LABELS[listing.tipo] || listing.tipo)}</span></td>
          <td>${escapeHtml(listing.ciudad)}</td>
          <td class="price-cell">${formatMoney(listing.precioBaseNoche, listing.moneda)}</td>
          <td class="capacity-cell">${roomTypesSummary(listing)}</td>
          <td><span class="status-badge ${Number(listing.habitacionesDisponibles) > 0 ? 'available' : 'unavailable'}">${Number(listing.habitacionesDisponibles) > 0 ? `${Number(listing.habitacionesDisponibles)} disponible(s)` : 'Agotado'}</span></td>
          <td class="actions-cell">
            <button class="row-action" type="button" data-action="edit" data-id="${escapeHtml(listing.id)}" aria-label="Editar ${escapeHtml(listing.nombre)}">Editar</button>
            ${currentUser?.role === 'admin' ? `<button class="row-action delete" type="button" data-action="delete" data-id="${escapeHtml(listing.id)}" aria-label="Eliminar ${escapeHtml(listing.nombre)}">Eliminar</button>` : ''}
          </td>
        </tr>`,
    )
    .join('');
}

let usersSeq = 0;
async function loadUsers(options) {
  const silent = isSilent(options);
  const target = document.querySelector('#user-table-body');
  // No se repinta mientras el admin elige o guarda un rol.
  if (
    silent &&
    (target.contains(document.activeElement) ||
      target.querySelector('.user-role-select:disabled:not([data-self])'))
  ) {
    return true;
  }
  const seq = ++usersSeq;
  const error = document.querySelector('#user-form-error');
  if (!silent) {
    error.hidden = true;
    setLoadingRow(target, 6, 'Cargando usuarios…');
  }
  try {
    const result = await apiRequest('/admin/usuarios');
    const users = Array.isArray(result?.data) ? result.data : null;
    if (!users)
      throw new Error('La API devolvió una lista de usuarios no válida.');
    if (seq !== usersSeq) return true;
    if (!hasChanged('users', users) && silent) return true;
    if (!users.length) {
      setLoadingRow(target, 6, 'No hay cuentas registradas.');
      return true;
    }
    target.innerHTML = users
      .map(
        (user) => `
        <tr>
          <td><div class="guest-cell"><strong>${escapeHtml(user.fullName || 'Sin nombre')}</strong><small>${escapeHtml(user.email)}</small></div></td>
          <td>${user.cedula ? `<span class="doc-number">${escapeHtml(user.cedula)}</span>` : '<span class="muted-cell" title="La cuenta puede agregarla en Mi perfil">Sin cédula</span>'}</td>
          <td>${escapeHtml(user.phone || '—')}</td>
          <td>
            <select class="user-role-select" data-user-id="${escapeHtml(user.id)}" aria-label="Rol de ${escapeHtml(user.email)}" ${user.id === currentUser?.id ? 'disabled data-self' : ''}>
              <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Administrador</option>
              <option value="empleado" ${user.role === 'empleado' ? 'selected' : ''}>Empleado</option>
              <option value="cliente" ${user.role === 'cliente' ? 'selected' : ''}>Cliente</option>
            </select>
          </td>
          <td>${formatDate(user.createdAt)}</td>
          <td><span class="status-badge ${user.emailConfirmed ? 'confirmada' : 'pendiente'}">${user.emailConfirmed ? 'Activo' : 'Pendiente'}</span></td>
        </tr>`,
      )
      .join('');
    return true;
  } catch (requestError) {
    if (seq !== usersSeq) return false;
    if (!silent) {
      liveSignatures.users = undefined;
      setLoadingRow(target, 6, 'No se pudieron cargar los usuarios.');
      error.textContent = requestError.message;
      error.hidden = false;
    }
    return false;
  }
}

let bookingsById = new Map();
let bookingsSeq = 0;
let bookingsLoadedOnce = false;

// Avisa de reservas nuevas y de las que cambiaron de estado (p. ej. las que
// Booking crea o cancela) sin que el personal tenga que recargar.
function notifyBookingChanges(previous, bookings) {
  const fresh = bookings.filter((booking) => !previous.has(booking.id));
  const cancelled = bookings.filter(
    (booking) =>
      previous.has(booking.id) &&
      booking.estado === 'cancelada' &&
      previous.get(booking.id).estado !== 'cancelada',
  );
  if (fresh.length === 1) {
    const origin = fresh[0].externalOrderId ? ' desde Booking' : '';
    showToast(
      `Nueva reserva${origin}: ${fresh[0].clienteNombre || 'huésped'} · ${fresh[0].alojamiento?.nombre || 'alojamiento'}.`,
    );
  } else if (fresh.length > 1) {
    showToast(`Llegaron ${fresh.length} reservas nuevas.`);
  } else if (cancelled.length === 1) {
    const origin = cancelled[0].externalOrderId ? ' desde Booking' : '';
    showToast(
      `Reserva cancelada${origin}: ${cancelled[0].clienteNombre || 'huésped'}.`,
    );
  } else if (cancelled.length > 1) {
    showToast(`Se cancelaron ${cancelled.length} reservas.`);
  }
  return new Set(fresh.map((booking) => booking.id));
}

async function loadBookings(options) {
  const silent = isSilent(options);
  // Un refresco automático no se encima a otro; una carga pedida por el
  // usuario sí, y la respuesta más reciente es la que se pinta.
  if (silent && bookingsLoading) return true;
  const seq = ++bookingsSeq;
  bookingsLoading = true;
  const error = document.querySelector('#booking-error');
  if (!silent) {
    error.hidden = true;
    setLoadingRow(bookingBody, 7, 'Cargando reservas…');
  }
  try {
    const result = await apiRequest('/reservas');
    const bookings = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(bookings)) {
      throw new Error('La API devolvió una lista de reservas no válida.');
    }
    if (seq !== bookingsSeq) return true;
    error.hidden = true;
    const updatedAt = new Intl.DateTimeFormat('es-EC', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());
    if (!hasChanged('bookings', bookings) && silent) {
      document.querySelector('#booking-table-count').textContent =
        `${bookings.length} ${bookings.length === 1 ? 'reserva' : 'reservas'} recibidas · en vivo · actualizado ${updatedAt}`;
      return true;
    }
    const newIds =
      silent && bookingsLoadedOnce
        ? notifyBookingChanges(bookingsById, bookings)
        : new Set();
    bookingsLoadedOnce = true;
    document.querySelector('#stat-bookings').textContent = String(
      bookings.length,
    );
    document.querySelector('#nav-booking-count').textContent = String(
      bookings.length,
    );
    document.querySelector('#booking-table-count').textContent =
      `${bookings.length} ${bookings.length === 1 ? 'reserva' : 'reservas'} recibidas · en vivo · actualizado ${updatedAt}`;

    if (!bookings.length) {
      bookingsById = new Map();
      setLoadingRow(bookingBody, 7, 'Todavía no se han recibido reservas.');
      document.querySelector('#stat-revenue').textContent = formatMoney(0);
      return true;
    }

    const revenueByCurrency = bookings.reduce((totals, booking) => {
      if (booking.estado !== 'cancelada') {
        const currency = booking.moneda || 'USD';
        totals.set(
          currency,
          (totals.get(currency) || 0) + (Number(booking.precioTotal) || 0),
        );
      }
      return totals;
    }, new Map());
    document.querySelector('#stat-revenue').textContent =
      revenueByCurrency.size > 0
        ? Array.from(revenueByCurrency, ([currency, total]) =>
            formatMoney(total, currency),
          ).join(' · ')
        : formatMoney(0);
    bookingsById = new Map(bookings.map((booking) => [booking.id, booking]));
    const isAdmin = currentUser?.role === 'admin';
    bookingBody.innerHTML = bookings
      .map((booking) => {
        const accommodation = booking.alojamiento?.nombre || 'Alojamiento';
        const status = STATUS_LABELS[booking.estado] || booking.estado || '—';
        const assignedRooms = Array.isArray(booking.habitacionesAsignadas)
          ? booking.habitacionesAsignadas
          : [];
        const roomDetailsMarkup = assignedRooms.length
          ? assignedRooms
              .map((room) => {
                const cleaningUntil =
                  room.estado === 'LIMPIEZA' && room.limpiezaHasta
                    ? ` · hasta ${formatDate(room.limpiezaHasta, true)}`
                    : '';
                return `<small>${escapeHtml(room.codigo)} · ${escapeHtml(ROOM_STATUS_LABELS[room.estado] || room.estado)}${cleaningUntil}</small>`;
              })
              .join('')
          : '<small>Habitación sin asignación</small>';
        // Cada reserva se cancela donde se hizo: las de Booking, solo en Booking.
        const cancelButton =
          booking.estadoIntegracion !== 'CONFIRMED'
            ? ''
            : booking.externalOrderId
              ? '<small class="cancel-origin-note">Solo se cancela desde Booking</small>'
              : `<button class="row-action delete" type="button" data-action="cancel" data-reservation-id="${escapeHtml(booking.id)}" aria-label="Cancelar la reserva de ${escapeHtml(booking.clienteNombre)}">Cancelar reserva</button>`;
        const adminOperations = !isAdmin
          ? ''
          : booking.estadoIntegracion === 'CONFIRMED'
            ? `<button class="row-action" type="button" data-action="checkin" data-reservation-id="${escapeHtml(booking.id)}"${booking.externalOrderId ? ` data-order-id="${escapeHtml(booking.externalOrderId)}"` : ''}>Registrar llegada</button>`
            : booking.estadoIntegracion === 'CHECKED_IN'
              ? `<button class="row-action" type="button" data-action="checkout" data-reservation-id="${escapeHtml(booking.id)}">Registrar salida</button>`
              : booking.estadoIntegracion === 'CHECKED_OUT' &&
                  assignedRooms.some((room) => room.estado === 'LIMPIEZA')
                ? `<button class="row-action" type="button" data-action="mark-clean" data-reservation-id="${escapeHtml(booking.id)}">Marcar limpia</button>`
                : '';
        const operationsCell =
          adminOperations || cancelButton
            ? `<div class="row-actions-stack">${adminOperations}${cancelButton}</div>`
            : '—';
        const cancellationNote =
          booking.estado === 'cancelada' &&
          (booking.canceladaPor || booking.externalOrderId)
            ? `<small class="cancel-note">${booking.externalOrderId ? 'Cancelada desde Booking' : `Por ${escapeHtml(CANCELLED_BY_LABELS[booking.canceladaPor] || booking.canceladaPor)}`}${
                booking.porcentajeReembolso !== null &&
                booking.porcentajeReembolso !== undefined
                  ? ` · reembolso ${Number(booking.porcentajeReembolso)} %`
                  : ''
              }${booking.motivoCancelacion ? ` · ${escapeHtml(booking.motivoCancelacion)}` : ''}</small>`
            : '';
        const source = booking.externalOrderId
          ? `Booking · ${booking.externalOrderId}`
          : 'Marketplace';
        const integrationStatus =
          INTEGRATION_STATUS_LABELS[booking.estadoIntegracion] ||
          booking.estadoIntegracion ||
          '';
        const roomDetails = [
          booking.tipoHabitacionNombre || booking.tipoHabitacionCodigo,
          `${Number(booking.cantidadHabitaciones) || 1} habitación(es)`,
          `${Number(booking.numHuespedes) || 0} huésped(es)`,
        ]
          .filter(Boolean)
          .join(' · ');
        return `
          <tr${newIds.has(booking.id) ? ' class="row-live-new"' : ''}>
            <td><div class="guest-cell"><strong>${escapeHtml(booking.clienteNombre)}</strong><small>${escapeHtml(booking.clienteEmail)}</small></div></td>
            <td><div class="guest-cell"><strong>${escapeHtml(accommodation)}</strong><small>${escapeHtml(source)}</small></div></td>
            <td class="stay-cell">${formatDate(booking.fechaCheckin)} – ${formatDate(booking.fechaCheckout)}<small>${escapeHtml(roomDetails)}</small></td>
            <td class="price-cell">${formatMoney(booking.precioTotal, booking.moneda)}</td>
            <td><span class="status-badge ${escapeHtml(booking.estado)}">${escapeHtml(status)}</span><small>${escapeHtml(integrationStatus)}</small>${cancellationNote}</td>
            <td>${formatDate(booking.createdAt)}</td>
            <td>${roomDetailsMarkup}${operationsCell}</td>
          </tr>`;
      })
      .join('');
    return true;
  } catch (requestError) {
    if (seq !== bookingsSeq) return false;
    if (!silent) {
      liveSignatures.bookings = undefined;
      document.querySelector('#stat-bookings').textContent = '—';
      document.querySelector('#stat-revenue').textContent = '—';
      document.querySelector('#nav-booking-count').textContent = '—';
      document.querySelector('#booking-table-count').textContent =
        'No se pudieron consultar las reservas';
      setLoadingRow(bookingBody, 7, 'No se pudieron cargar las reservas.');
    }
    showSectionError('#booking-error', requestError.message);
    return false;
  } finally {
    if (seq === bookingsSeq) bookingsLoading = false;
  }
}

let eventsSeq = 0;
async function loadEvents(options) {
  const silent = isSilent(options);
  const seq = ++eventsSeq;
  const error = document.querySelector('#event-error');
  if (!silent) {
    error.hidden = true;
    setLoadingRow(eventBody, 3, 'Consultando eventos registrados…');
  }
  try {
    const result = await apiRequest('/admin/eventos?limit=50');
    const events = Array.isArray(result) ? result : result.data;
    if (!Array.isArray(events)) {
      throw new Error('La API devolvió un registro de eventos no válido.');
    }
    if (seq !== eventsSeq) return true;
    error.hidden = true;
    if (!hasChanged('events', events) && silent) return true;
    document.querySelector('#stat-events').textContent = String(events.length);
    document.querySelector('#event-count-pill').textContent =
      `${events.length} ${events.length === 1 ? 'evento' : 'eventos'}`;
    document.querySelector('#event-table-count').textContent =
      `${events.length} ${events.length === 1 ? 'evento registrado' : 'eventos registrados'}`;

    if (!events.length) {
      setLoadingRow(
        eventBody,
        3,
        'Aún no hay eventos. Al crear una reserva, aparecerá aquí.',
      );
      return true;
    }

    eventBody.innerHTML = events
      .map((event) => {
        const payload =
          typeof event.payload === 'string'
            ? event.payload
            : JSON.stringify(event.payload ?? {});
        return `
          <tr>
            <td><span class="event-badge">${escapeHtml(event.tipoEvento)}</span></td>
            <td><div class="payload-preview" title="${escapeHtml(payload)}">${escapeHtml(payload)}</div></td>
            <td class="event-time">${formatDate(event.creadoEn, true)}</td>
          </tr>`;
      })
      .join('');
    return true;
  } catch (requestError) {
    if (seq !== eventsSeq) return false;
    if (silent) {
      showSectionError('#event-error', requestError.message);
      return false;
    }
    liveSignatures.events = undefined;
    document.querySelector('#stat-events').textContent = '—';
    document.querySelector('#event-count-pill').textContent = 'Sin conexión';
    document.querySelector('#event-table-count').textContent =
      'No se pudo consultar el registro EDA';
    setLoadingRow(
      eventBody,
      3,
      'No se pudieron cargar los eventos registrados.',
    );
    showSectionError('#event-error', requestError.message);
    return false;
  }
}

function roomTypesSummary(listing) {
  const rooms = (listing.tiposHabitacion || []).filter((room) => room.cantidad > 0);
  if (!rooms.length) {
    return `${Number(listing.capacidadMaxima) || 0} personas`;
  }
  const detail = rooms
    .map((room) => `${room.cantidad} ${escapeHtml(room.nombre.replace(/^Habitación\s+/i, '').toLowerCase())} (${room.camas} ${room.camas === 1 ? 'cama' : 'camas'})`)
    .join(' · ');
  return `${rooms.reduce((sum, room) => sum + room.cantidad, 0)} hab. · hasta ${rooms.reduce((sum, room) => sum + room.cantidad * room.capacidadAdultos, 0)} personas<small>${detail}</small>`;
}

function resetFormError() {
  const error = document.querySelector('#form-error');
  error.hidden = true;
  error.textContent = '';
}

function openCreateModal() {
  listingForm.reset();
  listingForm.elements.id.value = '';
  listingForm.elements.moneda.value = 'USD';
  loadRoomRows([]);
  document.querySelector('#listing-modal-title').textContent =
    'Agregar alojamiento';
  document.querySelector('#save-listing-button').textContent =
    'Guardar alojamiento';
  resetFormError();
  listingModal.showModal();
  listingForm.elements.nombre.focus();
}

function openEditModal(listing) {
  listingForm.reset();
  for (const field of [
    'id',
    'nombre',
    'tipo',
    'ciudad',
    'direccion',
    'precioBaseNoche',
    'moneda',
    'descripcion',
    'politicaCancelacion',
  ]) {
    listingForm.elements[field].value = listing[field] ?? '';
  }
  listingForm.elements.servicios.value = (listing.servicios || []).join(', ');
  listingForm.elements.imagenes.value = (listing.imagenes || []).join(', ');
  loadRoomRows(
    (listing.tiposHabitacion || []).length
      ? listing.tiposHabitacion
      : [
          {
            ...ROOM_PRESETS.matrimonial,
            nombre: 'Habitación estándar',
            codigo: 'HABITACION_ESTANDAR',
            cantidad: Number(listing.habitacionesDisponibles) || 1,
            capacidadAdultos: Number(listing.capacidadMaxima) || 2,
            precioNoche: Number(listing.precioBaseNoche) || '',
          },
        ],
  );
  document.querySelector('#listing-modal-title').textContent =
    'Editar alojamiento';
  document.querySelector('#save-listing-button').textContent =
    'Guardar cambios';
  resetFormError();
  listingModal.showModal();
  listingForm.elements.nombre.focus();
}

function setButtonBusy(button, busy, text) {
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = text;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || text;
    delete button.dataset.originalText;
  }
}

listingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  resetFormError();
  updateRoomSummary();
  if (!listingForm.reportValidity()) return;
  const tiposHabitacion = readRooms();
  if (!tiposHabitacion.some((room) => room.cantidad > 0)) {
    const formError = document.querySelector('#form-error');
    formError.textContent =
      'Agrega al menos un tipo de habitación con 1 habitación o más.';
    formError.hidden = false;
    return;
  }

  const formData = new FormData(listingForm);
  const id = String(formData.get('id') || '');
  const payload = {
    nombre: String(formData.get('nombre')).trim(),
    tipo: formData.get('tipo'),
    ciudad: String(formData.get('ciudad')).trim(),
    direccion: String(formData.get('direccion')).trim(),
    precioBaseNoche: Number(formData.get('precioBaseNoche')),
    moneda: String(formData.get('moneda')).trim().toUpperCase(),
    capacidadMaxima: Number(formData.get('capacidadMaxima')),
    habitacionesDisponibles: Number(formData.get('habitacionesDisponibles')),
    servicios: String(formData.get('servicios') || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    politicaCancelacion: String(
      formData.get('politicaCancelacion') || '',
    ).trim(),
    imagenes: String(formData.get('imagenes'))
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    descripcion: String(formData.get('descripcion') || '').trim(),
    tiposHabitacion,
  };
  const submitButton = document.querySelector('#save-listing-button');
  setButtonBusy(submitButton, true, 'Guardando…');

  try {
    await apiRequest(
      id ? `/alojamientos/${encodeURIComponent(id)}` : '/alojamientos',
      {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      },
    );
    listingModal.close();
    showToast(
      id
        ? 'Alojamiento actualizado correctamente.'
        : 'Alojamiento creado correctamente.',
    );
    await loadListings();
  } catch (requestError) {
    const formError = document.querySelector('#form-error');
    formError.textContent = requestError.message;
    formError.hidden = false;
  } finally {
    setButtonBusy(
      submitButton,
      false,
      id ? 'Guardar cambios' : 'Guardar alojamiento',
    );
  }
});

function askDelete(listing) {
  pendingDelete = listing;
  document.querySelector('#delete-description').textContent =
    `Se eliminará “${listing.nombre}”. Esta acción no se puede deshacer.`;
  const error = document.querySelector('#delete-error');
  error.hidden = true;
  error.textContent = '';
  deleteDialog.showModal();
}

document
  .querySelector('#confirm-delete-button')
  .addEventListener('click', async (event) => {
    if (!pendingDelete) return;
    const button = event.currentTarget;
    const error = document.querySelector('#delete-error');
    error.hidden = true;
    setButtonBusy(button, true, 'Eliminando…');

    try {
      await apiRequest(
        `/alojamientos/${encodeURIComponent(pendingDelete.id)}`,
        {
          method: 'DELETE',
        },
      );
      deleteDialog.close();
      showToast('Alojamiento eliminado correctamente.');
      pendingDelete = null;
      await loadListings();
    } catch (requestError) {
      error.textContent = requestError.message;
      error.hidden = false;
    } finally {
      setButtonBusy(button, false, 'Sí, eliminar');
    }
  });

listingBody.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const listing = listings.find((item) => item.id === button.dataset.id);
  if (!listing) return;
  if (button.dataset.action === 'edit') openEditModal(listing);
  if (button.dataset.action === 'delete') askDelete(listing);
});

document
  .querySelector('#user-create-form')
  .addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const error = document.querySelector('#user-form-error');
    error.hidden = true;
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    setButtonBusy(button, true, 'Creando cuenta…');
    try {
      await apiRequest('/admin/usuarios', {
        method: 'POST',
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      form.reset();
      form.elements.role.value = 'empleado';
      showToast('Cuenta creada y activada correctamente.');
      await loadUsers();
    } catch (requestError) {
      error.textContent = requestError.message;
      error.hidden = false;
    } finally {
      setButtonBusy(button, false, 'Crear cuenta');
    }
  });

document
  .querySelector('#user-table-body')
  .addEventListener('change', async (event) => {
    const select = event.target.closest('.user-role-select');
    if (!select || select.disabled) return;
    select.disabled = true;
    try {
      await apiRequest(
        `/admin/usuarios/${encodeURIComponent(select.dataset.userId)}/rol`,
        {
          method: 'PUT',
          body: JSON.stringify({ role: select.value }),
        },
      );
      showToast('Rol actualizado correctamente.');
      await loadUsers();
    } catch (requestError) {
      showToast(requestError.message, true);
      await loadUsers();
    }
  });

document
  .querySelector('#listing-search')
  .addEventListener('input', renderListings);
document
  .querySelector('#add-listing-button')
  .addEventListener('click', openCreateModal);
document
  .querySelector('#add-listing-button-top')
  .addEventListener('click', openCreateModal);
document
  .querySelector('#refresh-button')
  .addEventListener('click', loadListings);
document
  .querySelector('#refresh-bookings')
  .addEventListener('click', loadBookings);
bookingBody.addEventListener('click', async (event) => {
  const button =
    event.target instanceof Element
      ? event.target.closest('button[data-action]')
      : null;
  if (!button) return;

  const action = button.dataset.action;
  const reservationId = button.dataset.reservationId;
  if (!reservationId) {
    showToast('La reserva no tiene un identificador válido.', true);
    return;
  }
  if (action === 'cancel') {
    const booking = bookingsById.get(reservationId);
    if (booking) openCancelBooking(booking);
    return;
  }
  let huespedesReales;
  if (action === 'checkin') {
    const value = window.prompt('¿Cuántos huéspedes llegaron realmente?', '1');
    if (value === null) return;
    huespedesReales = Number(value);
    if (
      !Number.isInteger(huespedesReales) ||
      huespedesReales < 1 ||
      huespedesReales > 20
    ) {
      showToast('Ingresa un número entero de huéspedes entre 1 y 20.', true);
      return;
    }
  }

  button.disabled = true;
  try {
    let path;
    let body;
    if (action === 'checkin') {
      path = button.dataset.orderId
        ? `/reservas/${encodeURIComponent(button.dataset.orderId)}/checkin`
        : `/reservas/${encodeURIComponent(reservationId)}/checkin-local`;
      body = JSON.stringify({ huespedesReales });
    } else if (action === 'checkout') {
      path = `/reservas/${encodeURIComponent(reservationId)}/checkout`;
    } else if (action === 'mark-clean') {
      path = `/reservas/${encodeURIComponent(reservationId)}/limpieza/completar`;
    } else {
      return;
    }

    const result = await apiRequest(path, {
      method: 'POST',
      ...(body ? { body } : {}),
    });
    showToast(
      result?.message ||
        (action === 'checkin'
          ? 'Check-in registrado.'
          : action === 'checkout'
            ? 'Check-out registrado; habitación en limpieza durante 1 hora.'
            : 'Habitación marcada como limpia y disponible.'),
      Boolean(result?.warning),
    );
    await loadBookings();
  } catch (requestError) {
    showToast(requestError.message, true);
    button.disabled = false;
  }
});
document.querySelector('#refresh-events').addEventListener('click', loadEvents);
document.querySelector('#refresh-users').addEventListener('click', loadUsers);

document.querySelectorAll('[data-close]').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelector(`#${button.dataset.close}`).close();
  });
});
for (const dialog of [listingModal, deleteDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
deleteDialog.addEventListener('close', () => {
  if (!document.querySelector('#confirm-delete-button').disabled) {
    pendingDelete = null;
  }
});

document.querySelector('#current-date').textContent = new Intl.DateTimeFormat(
  'es-EC',
  {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  },
)
  .format(new Date())
  .toLocaleUpperCase('es');

document.querySelectorAll('.side-link').forEach((link) => {
  link.addEventListener('click', () => {
    document.querySelectorAll('.side-link').forEach((item) => {
      item.classList.remove('active');
      item.removeAttribute('aria-current');
    });
    link.classList.add('active');
    link.setAttribute('aria-current', 'page');
  });
});

document
  .querySelector('#mobile-menu-button')
  .addEventListener('click', (event) => {
    const expanded =
      event.currentTarget.getAttribute('aria-expanded') === 'true';
    event.currentTarget.setAttribute('aria-expanded', String(!expanded));
    document
      .querySelector('.sidebar')
      .classList.toggle('mobile-open', !expanded);
  });

async function initializeAdmin() {
  try {
    const user = await window.BookingAuth.fetchProfile();
    if (!user) {
      window.BookingAuth.goToLogin('/admin/');
      return;
    }
    if (user.role !== 'admin' && user.role !== 'empleado') {
      window.location.replace('/marketplace/?accessDenied=admin');
      return;
    }
    currentUser = user;
    if (user.role === 'empleado') document.body.classList.add('employee-view');

    const profile = document.querySelector('.profile-link');
    profile.querySelector('strong').textContent =
      user.fullName || user.email || 'Usuario';
    profile.querySelector('small').textContent =
      user.role === 'admin' ? 'Sesión de administrador' : 'Sesión de empleado';
    document.querySelector('.welcome-row h1 em').textContent =
      user.fullName?.split(/\s+/)[0] || user.role;
    document.querySelector('#logout-button').addEventListener('click', () => {
      window.BookingAuth.clearSession();
      window.location.assign('/marketplace/');
    });
    document.body.classList.remove('auth-pending');
    document.querySelector('#admin-auth-check').hidden = true;
    await Promise.all([
      loadListings(),
      loadBookings(),
      loadGuests(),
      ...(user.role === 'admin' ? [loadEvents(), loadUsers()] : []),
    ]);
  } catch (error) {
    console.error('No se pudo validar el acceso administrativo.', error);
    window.location.replace('/login/?next=%2Fadmin%2F');
  }
}

// ---- Cancelación de reservas por administradores y empleados ----
const cancelBookingDialog = document.querySelector('#cancel-booking-dialog');
const cancelBookingForm = document.querySelector('#cancel-booking-form');
const cancelBookingSummary = document.querySelector('#cancel-booking-summary');
const cancelPolicyResult = document.querySelector('#cancel-policy-result');
const cancelBookingError = document.querySelector('#cancel-booking-error');
const confirmCancelButton = document.querySelector('#confirm-cancel-booking');
let pendingCancellation = null;

const CANCELLED_BY_LABELS = {
  CLIENTE: 'el cliente',
  ADMIN: 'el personal (pedido del huésped)',
  HOTEL: 'el hotel',
  SAGA_ORCHESTRATOR: 'Booking (compensación)',
};

// Misma regla que cancel_alojamiento_order_v2: 100 % hasta 48 h antes del
// check-in a las 14:00 de Guayaquil (UTC-5, sin horario de verano).
function refundPreview(booking, source) {
  const total = Number(booking.precioTotal) || 0;
  if (source === 'HOTEL') return { percent: 100, amount: total, deadline: null };
  const checkinUtc = Date.parse(`${booking.fechaCheckin}T14:00:00-05:00`);
  const deadline = new Date(checkinUtc - 48 * 3600 * 1000);
  const percent = Date.now() <= deadline.getTime() ? 100 : 0;
  return { percent, amount: (total * percent) / 100, deadline };
}

function renderCancellationPolicy() {
  if (!pendingCancellation) return;
  const source = cancelBookingForm.elements.solicitadoPor.value;
  const preview = refundPreview(pendingCancellation, source);
  const currency = pendingCancellation.moneda || 'USD';
  const deadlineText = preview.deadline
    ? new Intl.DateTimeFormat('es-EC', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'America/Guayaquil',
      }).format(preview.deadline)
    : '';
  cancelPolicyResult.dataset.refund = preview.percent > 0 ? 'full' : 'none';
  cancelPolicyResult.innerHTML =
    preview.percent > 0
      ? `<strong>Reembolso del ${preview.percent} %: ${escapeHtml(formatMoney(preview.amount, currency))}</strong><small>${
          source === 'HOTEL'
            ? 'El hotel asume la cancelación.'
            : `Dentro del plazo gratuito (hasta el ${escapeHtml(deadlineText)}).`
        }</small>`
      : `<strong>Sin reembolso: penalidad de ${escapeHtml(formatMoney(Number(pendingCancellation.precioTotal) || 0, currency))}</strong><small>El plazo gratuito terminó el ${escapeHtml(deadlineText)}. Si la cancelación es por causa del hotel, elige “El hotel”.</small>`;
}

function openCancelBooking(booking) {
  pendingCancellation = booking;
  cancelBookingForm.reset();
  cancelBookingError.hidden = true;
  confirmCancelButton.disabled = false;
  confirmCancelButton.textContent = 'Sí, cancelar reserva';
  const source = booking.externalOrderId
    ? ` · reserva de Booking ${booking.externalOrderId} (se notificará a Booking)`
    : '';
  cancelBookingSummary.textContent = `${booking.clienteNombre || 'Huésped'} · ${booking.alojamiento?.nombre || 'Alojamiento'} · ${formatDate(booking.fechaCheckin)} – ${formatDate(booking.fechaCheckout)} · ${formatMoney(booking.precioTotal, booking.moneda)}${source}. Las habitaciones quedarán libres para otras reservas.`;
  renderCancellationPolicy();
  cancelBookingDialog.showModal();
  cancelBookingForm.elements.motivo.focus();
}

cancelBookingForm.addEventListener('change', (event) => {
  if (event.target.name === 'solicitadoPor') renderCancellationPolicy();
});

cancelBookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!pendingCancellation) return;
  const motivo = cancelBookingForm.elements.motivo.value.trim();
  if (motivo.length < 3) {
    cancelBookingError.textContent =
      'Escribe el motivo de la cancelación (mínimo 3 caracteres).';
    cancelBookingError.hidden = false;
    cancelBookingForm.elements.motivo.focus();
    return;
  }
  cancelBookingError.hidden = true;
  confirmCancelButton.disabled = true;
  confirmCancelButton.textContent = 'Cancelando…';
  try {
    const result = await apiRequest(
      `/reservas/${encodeURIComponent(pendingCancellation.id)}/cancelar-admin`,
      {
        method: 'POST',
        body: JSON.stringify({
          solicitadoPor: cancelBookingForm.elements.solicitadoPor.value,
          motivo,
        }),
      },
    );
    pendingCancellation = null;
    cancelBookingDialog.close();
    showToast(result?.message || 'Reserva cancelada.');
    await loadBookings();
  } catch (requestError) {
    cancelBookingError.textContent = requestError.message;
    cancelBookingError.hidden = false;
    confirmCancelButton.disabled = false;
    confirmCancelButton.textContent = 'Sí, cancelar reserva';
  }
});

cancelBookingDialog.addEventListener('click', (event) => {
  if (event.target === cancelBookingDialog) cancelBookingDialog.close();
});
cancelBookingDialog.addEventListener('close', () => {
  pendingCancellation = null;
});

// ---- Editor de habitaciones del alojamiento ----
const roomList = document.querySelector('#room-list');
const roomSummary = document.querySelector('#room-summary');
const ROOM_PRESETS = {
  simple: { nombre: 'Habitación simple', camas: 1, descripcionCamas: '1 cama individual', capacidadAdultos: 1 },
  doble: { nombre: 'Habitación doble', camas: 2, descripcionCamas: '2 camas individuales', capacidadAdultos: 2 },
  matrimonial: { nombre: 'Habitación matrimonial', camas: 1, descripcionCamas: '1 cama matrimonial', capacidadAdultos: 2 },
  familiar: { nombre: 'Habitación familiar', camas: 3, descripcionCamas: '1 cama matrimonial y 2 camas individuales', capacidadAdultos: 4 },
  suite: { nombre: 'Suite', camas: 1, descripcionCamas: '1 cama king', capacidadAdultos: 2 },
  otra: { nombre: '', camas: 1, descripcionCamas: '', capacidadAdultos: 2 },
};
let roomRowCounter = 0;

function addRoomRow(room = {}) {
  roomRowCounter += 1;
  const id = `room-${roomRowCounter}`;
  const row = document.createElement('div');
  row.className = 'room-row';
  row.innerHTML = `
    <input type="hidden" data-room="codigo" value="${escapeHtml(room.codigo || '')}" />
    <label class="room-field room-field-name">Tipo de habitación
      <input data-room="nombre" required minlength="2" maxlength="100" placeholder="Ej. Habitación doble" value="${escapeHtml(room.nombre || '')}" />
    </label>
    <label class="room-field">Habitaciones
      <input data-room="cantidad" type="number" required min="0" max="500" step="1" value="${Number(room.cantidad ?? 1)}" aria-describedby="${id}-hint" />
    </label>
    <label class="room-field">Camas c/u
      <input data-room="camas" type="number" required min="1" max="10" step="1" value="${Number(room.camas ?? 1)}" />
    </label>
    <label class="room-field">Huéspedes c/u
      <input data-room="capacidadAdultos" type="number" required min="1" max="20" step="1" value="${Number(room.capacidadAdultos ?? 2)}" />
    </label>
    <label class="room-field">Precio/noche
      <span class="input-prefix"><span>$</span><input data-room="precioNoche" type="number" required min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${room.precioNoche ?? ''}" /></span>
    </label>
    <label class="room-field room-field-beds">Detalle de camas
      <input data-room="descripcionCamas" maxlength="100" placeholder="Ej. 1 cama matrimonial y 1 individual" value="${escapeHtml(room.descripcionCamas || '')}" />
    </label>
    <button type="button" class="row-action delete room-remove" aria-label="Quitar este tipo de habitación">Quitar</button>
    <small class="room-row-hint" id="${id}-hint"></small>`;
  roomList.append(row);
  updateRoomSummary();
  return row;
}

function readRooms() {
  return Array.from(roomList.querySelectorAll('.room-row')).map((row) => {
    const value = (name) => row.querySelector(`[data-room="${name}"]`).value.trim();
    return {
      ...(value('codigo') ? { codigo: value('codigo') } : {}),
      nombre: value('nombre'),
      cantidad: Number(value('cantidad')),
      camas: Number(value('camas')),
      capacidadAdultos: Number(value('capacidadAdultos')),
      precioNoche: Number(value('precioNoche')),
      ...(value('descripcionCamas') ? { descripcionCamas: value('descripcionCamas') } : {}),
    };
  });
}

function updateRoomSummary() {
  const rooms = readRooms();
  for (const [index, row] of Array.from(roomList.querySelectorAll('.room-row')).entries()) {
    const room = rooms[index];
    const beds = room.cantidad * room.camas;
    row.querySelector('.room-row-hint').textContent =
      room.cantidad > 0
        ? `${room.cantidad} ${room.cantidad === 1 ? 'habitación' : 'habitaciones'} × ${room.camas} ${room.camas === 1 ? 'cama' : 'camas'} = ${beds} ${beds === 1 ? 'cama' : 'camas'} · hasta ${room.cantidad * room.capacidadAdultos} huéspedes`
        : 'Sin habitaciones a la venta de este tipo.';
  }
  const offered = rooms.filter((room) => room.cantidad > 0);
  const totalRooms = offered.reduce((sum, room) => sum + room.cantidad, 0);
  const totalBeds = offered.reduce((sum, room) => sum + room.cantidad * room.camas, 0);
  const totalGuests = offered.reduce((sum, room) => sum + room.cantidad * room.capacidadAdultos, 0);
  const prices = offered.map((room) => room.precioNoche).filter((price) => price > 0);
  const fromPrice = prices.length ? Math.min(...prices) : 0;
  listingForm.elements.habitacionesDisponibles.value = String(totalRooms);
  listingForm.elements.capacidadMaxima.value = String(
    Math.max(1, ...offered.map((room) => room.capacidadAdultos || 1)),
  );
  listingForm.elements.precioBaseNoche.value = fromPrice ? fromPrice.toFixed(2) : '';
  roomSummary.textContent = rooms.length
    ? `Total: ${totalRooms} ${totalRooms === 1 ? 'habitación' : 'habitaciones'} en ${rooms.length} ${rooms.length === 1 ? 'tipo' : 'tipos'} · ${totalBeds} ${totalBeds === 1 ? 'cama' : 'camas'} · hasta ${totalGuests} huéspedes${fromPrice ? ` · desde ${formatMoney(fromPrice, listingForm.elements.moneda.value || 'USD')}/noche` : ''}`
    : 'Agrega al menos un tipo de habitación.';
}

function loadRoomRows(rooms) {
  roomList.replaceChildren();
  if (rooms.length === 0) {
    addRoomRow({ ...ROOM_PRESETS.matrimonial, nombre: 'Habitación estándar', cantidad: 1 });
  } else {
    rooms.forEach((room) => addRoomRow(room));
  }
}

document.querySelector('.room-presets').addEventListener('click', (event) => {
  const button = event.target.closest('[data-preset]');
  if (!button) return;
  const preset = ROOM_PRESETS[button.dataset.preset];
  const basePrice = Number(listingForm.elements.precioBaseNoche.value) || '';
  const row = addRoomRow({ ...preset, cantidad: 1, precioNoche: basePrice });
  row.querySelector(preset.nombre ? '[data-room="precioNoche"]' : '[data-room="nombre"]').focus();
});
roomList.addEventListener('input', updateRoomSummary);
roomList.addEventListener('click', (event) => {
  const remove = event.target.closest('.room-remove');
  if (!remove) return;
  if (roomList.querySelectorAll('.room-row').length === 1) {
    showToast('El alojamiento necesita al menos un tipo de habitación.', true);
    return;
  }
  remove.closest('.room-row').remove();
  updateRoomSummary();
});

// ---- Huéspedes (los mismos datos que Booking: cédula, nombre y correo) ----
const DOCUMENT_LABELS = { CEDULA: 'Cédula', PASAPORTE: 'Pasaporte', RUC: 'RUC' };
const guestForm = document.querySelector('#guest-create-form');
const guestError = document.querySelector('#guest-form-error');
const guestHint = document.querySelector('#guest-form-hint');

// Mismo algoritmo (módulo 10) que valida el backend.
function isValidEcuadorianId(value) {
  if (!/^[0-9]{10}$/.test(value)) return false;
  const province = Number(value.slice(0, 2));
  if (province < 1 || province > 24 || Number(value[2]) > 5) return false;
  const sum = value
    .slice(0, 9)
    .split('')
    .reduce((total, digit, index) => {
      const weighted = index % 2 === 0 ? Number(digit) * 2 : Number(digit);
      return total + (weighted > 9 ? weighted - 9 : weighted);
    }, 0);
  return (10 - (sum % 10)) % 10 === Number(value[9]);
}

let guestsSeq = 0;
async function loadGuests(options) {
  const silent = isSilent(options);
  const seq = ++guestsSeq;
  const target = document.querySelector('#guest-table-body');
  if (!silent) setLoadingRow(target, 4, 'Cargando huéspedes…');
  try {
    const result = await apiRequest('/admin/clientes');
    const guests = Array.isArray(result?.data) ? result.data : [];
    if (seq !== guestsSeq) return true;
    if (!hasChanged('guests', guests) && silent) return true;
    if (!guests.length) {
      setLoadingRow(target, 4, 'Todavía no hay huéspedes registrados.');
      return true;
    }
    target.innerHTML = guests
      .map(
        (guest) => `
          <tr>
            <td><div class="guest-cell"><strong>${escapeHtml(guest.nombreCompleto)}</strong><small>${escapeHtml(guest.email)}</small></div></td>
            <td><div class="guest-cell"><strong>${escapeHtml(guest.identificacion)}</strong><small>${escapeHtml(DOCUMENT_LABELS[guest.tipoDocumento] || guest.tipoDocumento)}</small></div></td>
            <td>${escapeHtml(guest.telefono || '—')}</td>
            <td>${formatDate(guest.updatedAt, true)}</td>
          </tr>`,
      )
      .join('');
    return true;
  } catch (requestError) {
    if (seq !== guestsSeq) return false;
    if (!silent) {
      liveSignatures.guests = undefined;
      setLoadingRow(target, 4, 'No se pudieron cargar los huéspedes.');
      guestError.textContent = requestError.message;
      guestError.hidden = false;
    }
    return false;
  }
}

guestForm.elements.identificacion.addEventListener('input', () => {
  const value = guestForm.elements.identificacion.value.trim();
  guestHint.dataset.state =
    value.length === 10 ? (isValidEcuadorianId(value) ? 'ok' : 'error') : '';
  guestHint.textContent =
    value.length === 10
      ? isValidEcuadorianId(value)
        ? 'Cédula ecuatoriana válida.'
        : 'Esta cédula no es válida: revisa los dígitos.'
      : 'La cédula ecuatoriana se valida automáticamente. Si el correo ya existe, se actualizan sus datos.';
});

guestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  guestError.hidden = true;
  const identificacion = guestForm.elements.identificacion.value
    .trim()
    .toUpperCase();
  if (!guestForm.reportValidity()) return;
  if (/^[0-9]{10}$/.test(identificacion) && !isValidEcuadorianId(identificacion)) {
    guestError.textContent = 'La cédula ecuatoriana no es válida.';
    guestError.hidden = false;
    guestForm.elements.identificacion.focus();
    return;
  }
  const telefono = guestForm.elements.telefono.value.trim();
  const button = guestForm.querySelector('button[type="submit"]');
  setButtonBusy(button, true, 'Guardando…');
  try {
    const result = await apiRequest('/admin/clientes', {
      method: 'POST',
      body: JSON.stringify({
        identificacion,
        nombreCompleto: guestForm.elements.nombreCompleto.value.trim(),
        email: guestForm.elements.email.value.trim(),
        ...(telefono ? { telefono } : {}),
      }),
    });
    showToast(
      `Huésped ${result?.data?.nombreCompleto || ''} guardado correctamente.`,
    );
    guestForm.reset();
    guestHint.dataset.state = '';
    await loadGuests();
  } catch (requestError) {
    guestError.textContent = requestError.message;
    guestError.hidden = false;
  } finally {
    setButtonBusy(button, false, 'Guardar huésped');
  }
});
document.querySelector('#refresh-guests').addEventListener('click', loadGuests);

// ---- Panel en vivo: el personal no necesita pulsar F5 ----
// Reservas, alojamientos (stock) y eventos se consultan cada 5 s; huéspedes y
// usuarios cada 15 s. Son lecturas baratas (≈45 peticiones/min, lejos del
// límite de 300/min por IP) y se pausan con la pestaña oculta. Si algo falla
// (red, 429) se espacian las consultas hasta 60 s y luego se recupera solo.
const LIVE_INTERVAL_MS = 5_000;
const LIVE_MAX_INTERVAL_MS = 60_000;
let liveTimer = null;
let liveTicking = false;
let liveTickCount = 0;
let liveFailures = 0;

function scheduleLiveRefresh(delay) {
  window.clearTimeout(liveTimer);
  liveTimer = window.setTimeout(liveRefreshTick, delay);
}

async function liveRefreshTick() {
  const isStaff =
    currentUser?.role === 'admin' || currentUser?.role === 'empleado';
  if (!isStaff || document.hidden || liveTicking) {
    scheduleLiveRefresh(LIVE_INTERVAL_MS);
    return;
  }
  liveTicking = true;
  liveTickCount += 1;
  const slowTick = liveTickCount % 3 === 0;
  const tasks = [];
  if (!cancelBookingDialog.open) tasks.push(loadBookings({ silent: true }));
  if (!listingModal.open && !deleteDialog.open) {
    tasks.push(loadListings({ silent: true }));
  }
  if (currentUser.role === 'admin') tasks.push(loadEvents({ silent: true }));
  if (slowTick) {
    tasks.push(loadGuests({ silent: true }));
    if (currentUser.role === 'admin') tasks.push(loadUsers({ silent: true }));
  }
  try {
    const results = await Promise.all(tasks);
    liveFailures = results.every((ok) => ok !== false) ? 0 : liveFailures + 1;
  } catch {
    liveFailures += 1;
  } finally {
    liveTicking = false;
  }
  scheduleLiveRefresh(
    Math.min(LIVE_MAX_INTERVAL_MS, LIVE_INTERVAL_MS * 2 ** liveFailures),
  );
}

// Al volver a la pestaña o a la ventana se actualiza al instante.
function refreshLiveNow() {
  if (!document.hidden) scheduleLiveRefresh(0);
}
document.addEventListener('visibilitychange', refreshLiveNow);
window.addEventListener('focus', refreshLiveNow);
window.addEventListener('online', refreshLiveNow);

void initializeAdmin().then(() => scheduleLiveRefresh(LIVE_INTERVAL_MS));
