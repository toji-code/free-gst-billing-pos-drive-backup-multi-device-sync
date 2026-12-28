!macro customInstall
  ; Register Windows Defender Firewall inbound rules for BGS Billing LAN Sync & Auto-Discovery
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BGS Billing LAN Sync (TCP 47820)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BGS Billing LAN Sync (TCP 47820)" dir=in action=allow protocol=TCP localport=47820 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BGS Billing LAN Discovery (UDP 47821)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BGS Billing LAN Discovery (UDP 47821)" dir=in action=allow protocol=UDP localport=47821 profile=private,domain'
!macroend

!macro customUnInstall
  ; Remove Windows Defender Firewall inbound rules on uninstall
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BGS Billing LAN Sync (TCP 47820)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BGS Billing LAN Discovery (UDP 47821)"'
!macroend
