{
  description = "A basic flake for Node.js development in Nix and NixOS";

  # Inputs are pinned with tack, in ./.tack
  outputs = {self, ...} @ args: let
    inherit ((import ./.tack) {overrides = args.tackOverrides or {};}) nixpkgs utils;
  in
    utils.lib.mkFlakeWith {
      forEachSystem = system: {
        outputs = utils.lib.forSystem self system;

        pkgs = import nixpkgs {
          inherit system;
        };
      };
    } {
      formatter = {pkgs, ...}: pkgs.alejandra;

      devShells = utils.lib.invokeAttrs {
        default = {outputs, ...}: outputs.devShells.nodejs;

        # Node.js development shell
        nodejs = {pkgs, ...}:
          pkgs.mkShell {
            meta.description = "A development shell with Node.js v24";

            packages = with pkgs; [
              nodejs_24
              corepack_24
              jq
              shellcheck
            ];
          };
      };
    };
}
