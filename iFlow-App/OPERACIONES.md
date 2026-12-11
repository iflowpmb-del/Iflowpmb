# Operaciones de iFlow

## Ingreso de mercadería

En **Inventario → Registrar producto** se indica el costo en USD por unidad y el pago total del lote. Para iPhone, iPad, MacBook y Apple Watch se carga una serie o IMEI por equipo. Para los accesorios se puede omitir. Si un lote anterior tiene varias series, al editarlo y guardar una por unidad se separan los equipos sin volver a registrar una compra.

| Modalidad | Qué se registra |
| --- | --- |
| Compra pagada | Entra el stock y sale de cada caja el importe pagado. |
| Pago parcial | Entra todo el stock, se descuenta lo entregado y queda la diferencia como deuda con el proveedor. |
| A crédito | Entra el stock y se registra el costo completo como deuda. |
| Stock inicial o ya contabilizado | Se incorpora el valor del inventario sin mover caja ni generar deuda. |

Por ejemplo, dos iPhone de USD 400 cada uno con un anticipo de USD 500 generan USD 800 de inventario y USD 300 pendientes al proveedor. El pago de esos USD 300 se registra desde la deuda existente. Volver a cargarlo como gasto descontaría el dinero dos veces.

En **Editar producto** se puede anular el ingreso completo si todo el lote sigue intacto y no hubo pagos posteriores. Una baja por pérdida o rotura reduce el stock y conserva el motivo. La baja deja la caja y las obligaciones con el proveedor como estaban.

## Reservas y ventas

- Al reservar se identifica al cliente. La seña entra en la caja elegida y queda como anticipo hasta entregar el equipo. Cancelar con devolución reintegra los importes en sus monedas de origen.
- Al finalizar la reserva se descuenta el anticipo una sola vez. En los campos de pago se escribe únicamente el dinero recibido en la entrega. El equipo de canje entra al inventario por su valor de toma.
- El descuento reduce el precio total. El costo financiero se calcula sobre el total descontado. La comisión, el costo financiero y el costo pagado por un encargo salen de la caja indicada al confirmar la venta. Para un encargo se asume que se paga el equipo al entregarlo. Si ya está comprado e ingresado en stock, usar una venta de stock.
- Un faltante se confirma como deuda del cliente. Un excedente requiere entregar el vuelto desde la caja elegida. Un cobro posterior reduce la deuda y aumenta la caja, sin repetir la venta.
- La anulación requiere la devolución efectiva de los importes y los equipos. Revierte el cobro inicial, el anticipo, los cobros posteriores, el vuelto, los costos y el canje. El equipo original vuelve disponible. La reserva queda cerrada y se conserva la venta anulada. Si el canje se revendió o la venta antigua no tiene un detalle de caja verificable, requiere conciliación.
- Los movimientos registran operador, fecha, cotización y variación por caja. Una operación que dejaría una caja sin fondos se rechaza completa.

## Saldos y registros anteriores

El capital incluye cajas convertidas a USD, inventario al costo y cuentas por cobrar. Se restan deudas a proveedores y señas pendientes de entrega. La ganancia de una venta surge del precio cobrado o por cobrar menos costo de mercadería, comisión y costo financiero. El margen divide la ganancia por el importe de venta.

En la primera operación de cada negocio, la transacción lee stock, deudas, ventas y reservas para calcular saldos iniciales. Conserva las cajas y una copia de los anteriores importes agregados en `previousBalances`. Si los comprobantes originales están incompletos, hace falta contrastar esos importes con los movimientos históricos. El cálculo inicial y la comprobación de series leen colecciones completas. Medir el tiempo y el costo con un volumen de datos representativo antes de publicar.

## Verificación técnica

Desde `iFlow-App`, con Node 22 y las dependencias instaladas mediante `npm ci` y `npm ci --prefix functions`, ejecutar `npm test`. La prueba local usa un DOM aislado y una base en memoria con reintentos de transacciones. No requiere credenciales.

Con Java y Firebase CLI disponibles, ejecutar también

```sh
firebase emulators:exec --only firestore --project demo-iflow "npm test && npm run test:firestore"
```

En ese modo las pruebas de operaciones usan el emulador local y la prueba de reglas valida registro, acceso entre negocios y permisos de empleados. Los formularios siguen usando datos aislados.

Antes de habilitar producción, probar en una copia representativa, contrastar la apertura con un arqueo y conservar un respaldo. Coordinar la actualización de las funciones `recordOperation` y `salesCatalog`, las reglas de Firestore y el sitio. Las versiones anteriores del sitio intentan escribir directamente los movimientos y son incompatibles con las reglas nuevas. Recargar las pestañas abiertas después de la actualización.
