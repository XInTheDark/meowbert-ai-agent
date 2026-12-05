import { createSecretCipher } from "./secret-crypto.js";

export const packvcsConfigCipher = createSecretCipher({
  salt: "meowbert:workspace-packvcs:v1",
  label: "packvcs configuration"
});
