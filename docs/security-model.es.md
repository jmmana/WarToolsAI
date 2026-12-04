# Modelo de seguridad

WarToolsAI aplica defensa en profundidad en cada implementación del runtime:

1. **Política de ejecución desactivada por defecto**: llamar a cualquier herramienta desactivada devuelve de inmediato `ok: false` con `error.code = "TOOL_DISABLED"`.
2. **Sandboxing del sistema de archivos (`fs.*`)**:
   - Todas las rutas se resuelven en relación con el `fsRoot` canónico.
   - El recorrido `../`, las rutas absolutas y los destinos de enlaces simbólicos que apuntan fuera de `fsRoot` (verificados mediante `realpath`) se rechazan con `SANDBOX_PATH_DENIED`.
3. **Protección SSRF en salida web (`web.*`)**:
   - Solo se permiten los protocolos `http:` y `https:` (`UNSUPPORTED_PROTOCOL`).
   - Los destinos deben coincidir con `security.httpAllowDomains` y no coincidir con `security.httpBlockDomains` (`DOMAIN_NOT_ALLOWED`).
   - Se bloquean las direcciones IP privadas, de loopback y de enlace local, tanto literales como resueltas por DNS (`PRIVATE_NETWORK_BLOCKED`).
   - Las redirecciones (`3xx`) se gestionan manualmente y se vuelven a validar en cada salto.
   - Los tiempos de espera de las peticiones devuelven errores estructurados `TIMEOUT`.
4. **Matemáticas solo con AST (`math.eval`)**:
   - Usa un parser de descenso recursivo sin `eval()` ni ejecución dinámica de código (`EXPRESSION_ERROR`, `DIVISION_BY_ZERO`).
5. **Salidas acotadas**:
   - Cada respuesta registra `meta.truncated` según `security.maxOutputChars`.
