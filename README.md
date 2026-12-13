<div align="center">

# 🌱 AlToque

**Rescata tu inventario antes de que venza.**

Un copiloto que transforma ventas e inventario en decisiones comerciales concretas.

`Hackathon` · `AWS` · `En desarrollo`

</div>

---

### La idea

Ayudar al encargado de un minimarket a identificar productos próximos a vencer,
anticipar sus ventas y comparar acciones para reducir la merma.

### Cómo funciona

**Importar CSV → Pronosticar → Detectar riesgo → Comparar descuentos → Actuar**

- **SageMaker** pronostica ventas para los próximos tres días.
- Un **optimizador** compara escenarios y calcula su valor económico estimado.
- **Bedrock** explica la recomendación y prepara un mensaje promocional.

### Tecnología

**Frontend:** HTML, CSS y TypeScript · **Backend y ML:** Python  
**AWS:** Amplify, API Gateway, Lambda, S3, DynamoDB, SageMaker y Bedrock.

> Las recomendaciones son estimaciones. La respuesta a descuentos se simula con
> supuestos explícitos; las decisiones requieren aprobación del usuario.
