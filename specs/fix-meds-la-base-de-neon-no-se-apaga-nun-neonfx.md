---
id: neonfx
title: "Meds: la base de Neon no se apaga nunca y se queda sin compute gratis"
label: FIX
date: 2026-12-16
showDate: true
done: false
created: 2026-12-16T15:32:43-03:00
---
Meds (~/Documents/Projects/medicine-reminder, medicine-reminder-pink.vercel.app) tiene despierta su base de Neon (neon-aquamarine-bell, floral-hill-76410155) casi todo el día: ~5,2 CU-horas por día contra 100 gratis por mes. A este ritmo se corta el viernes 19/12 (resultado de ^f17zge en Get Things Done).

Por qué: QStash llama a /api/cron cada 5 min y Vercel a /api/cron/backup cada 15. Cada llamada escribe heartbeat y hace el sweep en Neon (lib/reminders.ts runClock). Neon gratis se apaga recién tras 5 min sin uso, así que no llega a apagarse.

Objetivo: que la base se despierte solo cuando hay algo que avisar o alguien usa la app, sin que ningún recordatorio llegue tarde.

- [ ] Antes de tocar nada: commitear lo que está sin commitear (cuidadores y pausa: 20 archivos nuevos y 47 cambiados desde el 7/12). Lo que está online salió de esa carpeta.
- [ ] Una función que diga cuándo es el próximo aviso de todos: próxima toma (medicines.next_due_at, sin pausados), snooze (doses.remind_at), repetición a los 15 y 30 min, aviso "no tomado" a cuidadores a las 2 h, cierre como missed.
- [ ] Después de cada sweep, y de cada cambio desde la app (tomar, agregar, editar, pausar, mover un momento), pedirle a QStash un mensaje único para esa hora (con deduplicación). La lógica de dosis no cambia.
- [ ] Control: el schedule de QStash pasa de cada 5 min a cada 3 h; el backup de Vercel a cada 3 h desfasado, y su alarma "QStash dejó de andar" de 30 min a ~4 h.
- [ ] Tests contra la base local (meds_test), nunca producción. Deploy manual como dice el README.

Otra forma válida: guardar el "próximo aviso" fuera de Neon y que el reloj de 5 min lo mire antes de entrar a la base (si falta, entra igual).

Listo cuando: los recordatorios siguen llegando a horario y Neon muestra menos de ~1 CU-hora por día (mirarlo al día siguiente en console.neon.tech).
