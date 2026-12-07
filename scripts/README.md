# 🛠️ Scripts de apoyo

Se ejecutan desde la **raíz** del proyecto (la carpeta `booking-alojamiento`)
en la terminal de Visual Studio Code. Leen las variables del archivo `.env`.

| Script | Comando | Qué hace |
| :--- | :--- | :--- |
| `seed-admin.mjs` | `npm run seed:admin` | Crea o actualiza la cuenta administradora (requiere `ADMIN_SEED_PASSWORD`) |
| `seed-alojamientos.mjs` | `npm run seed:alojamientos` | Carga alojamientos de prueba |
| `seed-usuarios.mjs` | `npm run seed:usuarios` | Crea reservas con clientes ficticios para el panel |
| `crear-admin-rescate.mjs` | `node scripts/crear-admin-rescate.mjs` | Recupera el acceso admin si se perdió |
| `smoke-booking-integration.mjs` | `npm run test:e2e:booking` | Prueba real contra Azure: health, Supabase, ficha, disponibilidad y cotización (ver README §Smoke E2E) |
| `package-azure.ps1` | `.\scripts\package-azure.ps1` | Arma el ZIP de despliegue para Azure App Service |

⚠️ Los scripts de *seed* escriben en la base real de Supabase: úsalos solo con
datos de prueba.
