// Páginas de Facebook por país y textos listos para publicar. {enlace} se cambia por el enlace medible del país.
// Este archivo se sirve sin clave: aquí no van cifras, notas ni tareas (están en el servidor, colección admin_redes).
const REDES_PAISES = [
  {
    "code": "it",
    "country": "Italia",
    "name": "Be HAPPY",
    "handle": "@behappy.torino",
    "url": "https://www.facebook.com/behappy.torino",
    "site": "https://www.be-happyapp.com/",
    "businessId": "1298366260036463"
  },
  {
    "code": "es",
    "country": "España",
    "name": "Be Happy España",
    "handle": "@behappy.espana",
    "url": "https://www.facebook.com/behappy.espana",
    "site": "https://www.be-happyapp.com/es",
    "businessId": "1581013415086112"
  },
  {
    "code": "fr",
    "country": "Francia",
    "name": "Be Happy France",
    "handle": null,
    "url": "https://www.facebook.com/profile.php?id=61597908533673",
    "site": "https://www.be-happyapp.com/fr",
    "businessId": "1545115585343972"
  },
  {
    "code": "pt",
    "country": "Portugal",
    "name": "Be Happy Portugal",
    "handle": null,
    "url": null,
    "site": "https://www.be-happyapp.com/pt",
    "businessId": "1536967516163288"
  }
];
const REDES_TEXTOS = [
  {
    "id": "app",
    "title": "Presentación de la app",
    "use": "pagina",
    "text": {
      "it": "🏠 Un rubinetto che gocciola, una macchia di umidità o una presa che scalda?\n\nScatta una foto e BE HAPPY ti dice in pochi secondi cosa succede, se è urgente e come risolverlo da solo, passo dopo passo, con i materiali e gli attrezzi che ti servono.\n\nSe è qualcosa di pericoloso (gas, caldaia, elettricità), te lo dice chiaramente e ti consiglia di chiamare un professionista. E se serve davvero un tecnico, lo trovi nella tua zona direttamente dall'app.\n\n✅ Gratis: 1 diagnosi senza registrarti, 5 al mese con un account gratuito\n✅ Niente da scaricare dallo store: funziona dal browser\n✅ Prima di chiedere un preventivo, sai già cos'hai\n\n👉 Provalo: {enlace}",
      "es": "🏠 ¿Un grifo que gotea, una mancha de humedad o un enchufe que se calienta?\n\nHazle una foto y BE HAPPY te dice en segundos qué pasa, si es urgente y cómo arreglarlo tú mismo, paso a paso, con los materiales y herramientas que necesitas.\n\nSi es algo peligroso (gas, caldera, electricidad), te lo dice claro y te recomienda llamar a un profesional.\n\n✅ Gratis: 1 diagnóstico sin registrarte, 5 al mes con cuenta gratuita\n✅ No hay que descargar nada de la tienda: funciona desde el navegador\n✅ Antes de pedir presupuesto, ya sabes qué tienes\n\n👉 Pruébalo: {enlace}\n\n💬 Y tú, ¿qué es lo que más te ha dado guerra en casa? Cuéntalo en los comentarios y te digo qué suele ser 👇",
      "fr": "🏠 Un robinet qui goutte, une tache d'humidité ou une prise qui chauffe ?\n\nPrenez une photo : BE HAPPY vous dit en quelques secondes ce qui se passe, si c'est urgent et comment le réparer vous-même, étape par étape, avec le matériel et les outils nécessaires.\n\nSi c'est dangereux (gaz, chaudière, électricité), l'appli vous le dit clairement et vous conseille d'appeler un professionnel.\n\n✅ Gratuit : 1 diagnostic sans inscription, 5 par mois avec un compte gratuit\n✅ Rien à télécharger sur un store : ça marche depuis le navigateur\n✅ Avant de demander un devis, vous savez déjà ce que vous avez\n\n👉 Essayez : {enlace}",
      "pt": "🏠 Uma torneira a pingar, uma mancha de humidade ou uma tomada que aquece?\n\nTire uma fotografia e a BE HAPPY diz-lhe em segundos o que se passa, se é urgente e como resolver sozinho, passo a passo, com os materiais e ferramentas de que precisa.\n\nSe for perigoso (gás, caldeira, eletricidade), diz-lhe claramente e recomenda chamar um profissional.\n\n✅ Grátis: 1 diagnóstico sem registo, 5 por mês com conta gratuita\n✅ Não é preciso descarregar nada da loja: funciona no navegador\n✅ Antes de pedir orçamento, já sabe o que tem\n\n👉 Experimente: {enlace}"
    },
    "image": {}
  },
  {
    "id": "grupos",
    "title": "Averías de invierno, con guía gratis",
    "use": "grupo",
    "text": {
      "it": "Con il freddo tornano i soliti problemi: termosifoni che non scaldano, caldaie in blocco e muffa sui muri 🥶\n\nAbbiamo preparato una guida gratuita con quello che puoi controllare da solo prima di chiamare il tecnico:\nhttps://app.be-happyapp.com/guide/termosifone-freddo.html\n\nE se non sai bene cos'hai, scatta una foto con BE HAPPY: l'IA te lo spiega in pochi secondi (gratis, senza installare nulla). Se serve un tecnico, lo trovi nella tua zona:\n{enlace}",
      "es": "Con el frío salen los problemas de siempre: radiadores que no calientan, calderas bloqueadas y moho en las paredes 🥶\n\n¿Cuál te ha tocado a ti este invierno? Cuéntalo aquí abajo 👇\n\nHemos hecho una guía gratis con lo que puedes revisar tú antes de llamar al técnico:\nhttps://app.be-happyapp.com/es/guide/radiador-frio.html\n\nY si no sabes qué es lo que tienes, hazle una foto en BE HAPPY y la IA te lo explica en segundos (gratis, sin instalar nada):\n{enlace}",
      "fr": "Avec le froid reviennent les problèmes habituels : radiateurs qui ne chauffent pas, chaudières en panne et moisissure sur les murs 🥶\n\nOn a fait un guide gratuit avec ce que vous pouvez vérifier avant d'appeler le technicien :\nhttps://app.be-happyapp.com/fr/guide/radiateur-froid.html\n\nEt si vous ne savez pas trop ce que c'est, prenez une photo avec BE HAPPY et l'IA vous l'explique en quelques secondes (gratuit, rien à installer) :\n{enlace}",
      "pt": "Com o frio chegam os problemas de sempre: radiadores que não aquecem, caldeiras bloqueadas e bolor nas paredes 🥶\n\nFizemos um guia grátis com o que pode verificar antes de chamar o técnico:\nhttps://app.be-happyapp.com/pt/guide/radiador-frio.html\n\nE se não sabe bem o que tem, tire uma foto na BE HAPPY e a IA explica-lhe em segundos (grátis, sem instalar nada):\n{enlace}"
    },
    "image": {}
  },
  {
    "id": "grifo",
    "title": "Grifo que gotea",
    "use": "pagina",
    "text": {
      "it": "Il rubinetto gocciola?\n\n🔍 Possibile causa: cartuccia o guarnizione usurata.\n✅ Chiudi l’acqua sotto il lavello.\n✅ Cambia la cartuccia o la guarnizione.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "¿El grifo gotea?\n\n🔍 Posible causa: cartucho o junta desgastada.\n✅ Cierra el agua bajo el fregadero.\n✅ Cambia el cartucho o la junta.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "A torneira pinga?\n\n🔍 Causa possível: cartucho ou vedante gasto.\n✅ Feche a água debaixo do lava-loiça.\n✅ Troque o cartucho ou o vedante.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Le robinet goutte ?\n\n🔍 Cause possible : cartouche ou joint usé.\n✅ Coupez l’eau sous l’évier.\n✅ Changez la cartouche ou le joint.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-grifo.png",
      "es": "averias/es/es-grifo.png",
      "pt": "averias/pt/pt-grifo.png",
      "fr": "averias/fr/fr-grifo.png"
    }
  },
  {
    "id": "rele",
    "title": "Relé quemado del coche",
    "use": "pagina",
    "text": {
      "it": "Relè bruciato. L’auto non parte?\n\n🔍 Possibile causa: falso contatto o troppa corrente.\n✅ Spegni il quadro.\n✅ Controlla anche la base.\n✅ Usa un relè uguale.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #Auto #Officina #ConsigliAuto #Italia",
      "es": "Relé quemado. ¿No arranca?\n\n🔍 Posible causa: mal contacto o exceso de corriente.\n✅ Quita el contacto.\n✅ Revisa también la base.\n✅ Pon un relé igual.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Coche #Mecánica #ConsejosCoche #España",
      "pt": "Relé queimado. Não arranca?\n\n🔍 Causa possível: mau contacto ou excesso de corrente.\n✅ Desligue a ignição.\n✅ Veja também a base.\n✅ Use um relé igual.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Carro #Mecânica #DicasAuto #Portugal",
      "fr": "Relais grillé. Ne démarre plus ?\n\n🔍 Cause possible : mauvais contact ou surintensité.\n✅ Coupez le contact.\n✅ Vérifiez aussi le socle.\n✅ Mettez un relais identique.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Voiture #Mécanique #ConseilsAuto #France"
    },
    "image": {
      "it": "averias/it/it-rele.png",
      "es": "averias/es/es-rele.png",
      "pt": "averias/pt/pt-rele.png",
      "fr": "averias/fr/fr-rele.png"
    }
  },
  {
    "id": "unete",
    "title": "Únete a Be Happy",
    "use": "pagina",
    "text": {
      "it": "Una perdita, una spia accesa, una pianta che ingiallisce: con Be Happy fai una foto e capisci cosa fare. Iscriverti è gratis e hai le prove gratis incluse.\n👉 {enlace}\n#BeHappy #FaiDaTe #CasaItalia #Riparazioni #Torino",
      "es": "Una fuga, un testigo encendido, una planta que amarillea: con Be Happy haces una foto y entiendes qué hacer. Inscribirte es gratis y tienes pruebas gratis incluidas.\n👉 {enlace}\n#BeHappy #Bricolaje #HogarEspaña #Reparaciones #España",
      "pt": "Uma fuga, uma luz acesa no painel, uma planta a amarelecer: com a Be Happy tira uma foto e percebe o que fazer. A inscrição é gratuita e inclui testes grátis.\n👉 {enlace}\n#BeHappy #Bricolage #CasaPortugal #Reparações #Portugal",
      "fr": "Une fuite, un voyant allumé, une plante qui jaunit : avec Be Happy, prenez une photo et comprenez quoi faire. L’inscription est gratuite et les essais gratuits sont inclus.\n👉 {enlace}\n#BeHappy #Bricolage #MaisonFrance #Réparation #France"
    },
    "image": {
      "it": "app-y-redes/it/it-app-unete.png",
      "es": "app-y-redes/es/es-app-unete.png",
      "pt": "app-y-redes/pt/pt-app-unete.png",
      "fr": "app-y-redes/fr/fr-app-unete.png"
    }
  },
  {
    "id": "azalea",
    "title": "Cuidar una azalea",
    "use": "pagina",
    "text": {
      "it": "Foglie pallide? Ha fame.\n\n🔍 Possibile causa: carenza di ferro.\n✅ Concime per acidofile con ferro.\n✅ Annaffia con acqua senza calcare.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #Giardinaggio #Piante #PolliceVerde #Italia",
      "es": "¿Hojas pálidas? Tiene hambre.\n\n🔍 Posible causa: falta de hierro.\n✅ Abono para acidófilas con hierro.\n✅ Riega con agua sin cal.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Jardinería #Plantas #CuidaTusPlantas #España",
      "pt": "Folhas pálidas? Tem fome.\n\n🔍 Causa possível: falta de ferro.\n✅ Adubo para acidófilas com ferro.\n✅ Regue com água sem calcário.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Jardinagem #Plantas #DicasDeJardim #Portugal",
      "fr": "Feuilles pâles ? Elle a faim.\n\n🔍 Cause possible : manque de fer.\n✅ Engrais terre de bruyère + fer.\n✅ Arrosez à l’eau non calcaire.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Jardinage #Plantes #AstucesJardin #France"
    },
    "image": {
      "it": "averias/it/it-azalea.png",
      "es": "averias/es/es-azalea.png",
      "pt": "averias/pt/pt-azalea.png",
      "fr": "averias/fr/fr-azalea.png"
    }
  },
  {
    "id": "desague",
    "title": "Desagüe",
    "use": "pagina",
    "text": {
      "it": "Il sifone perde acqua?\n\n🔍 Possibile causa: ghiera lenta o guarnizione usurata.\n✅ Stringi la ghiera a mano.\n✅ Se gocciola ancora, cambia la guarnizione.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "¿El sifón pierde agua?\n\n🔍 Posible causa: tuerca floja o junta gastada.\n✅ Aprieta la tuerca con la mano.\n✅ Si sigue goteando, cambia la junta.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "O sifão perde água?\n\n🔍 Causa possível: porca solta ou vedante gasto.\n✅ Aperte a porca à mão.\n✅ Se continuar a pingar, troque o vedante.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Le siphon fuit ?\n\n🔍 Cause possible : écrou desserré ou joint usé.\n✅ Resserrez l’écrou à la main.\n✅ S’il goutte encore, changez le joint.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-desague.png",
      "es": "averias/es/es-desague.png",
      "pt": "averias/pt/pt-desague.png",
      "fr": "averias/fr/fr-desague.png"
    }
  },
  {
    "id": "ceramica",
    "title": "Cerámica",
    "use": "pagina",
    "text": {
      "it": "Piastrella rotta. Si può riparare.\n\n🔍 Possibile causa: un colpo o un vuoto sotto.\n✅ Togli i pezzi rotti.\n✅ Pulisci e livella la base.\n✅ Incolla quella nuova.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "Baldosa rota. Tiene arreglo.\n\n🔍 Posible causa: un golpe o un hueco debajo.\n✅ Retira los trozos.\n✅ Limpia y nivela la base.\n✅ Pega la nueva.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "Mosaico partido. Tem arranjo.\n\n🔍 Causa possível: uma pancada ou vazio por baixo.\n✅ Retire os pedaços.\n✅ Limpe e nivele a base.\n✅ Cole o novo.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Carreau cassé. Ça se répare.\n\n🔍 Cause possible : un choc ou un vide dessous.\n✅ Retirez les morceaux.\n✅ Nettoyez et nivelez.\n✅ Collez le nouveau.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-ceramica.png",
      "es": "averias/es/es-ceramica.png",
      "pt": "averias/pt/pt-ceramica.png",
      "fr": "averias/fr/fr-ceramica.png"
    }
  },
  {
    "id": "siguenos",
    "title": "Síguenos",
    "use": "pagina",
    "text": {
      "it": "Ci segui? Per favore, se non è chiedere troppo. 💛 Per te è un clic, per noi è la spinta per creare altri consigli gratis. Grazie di cuore!\n📲 @be_happyapp\n#BeHappy #Grazie #Italia #ConsigliCasa",
      "es": "¿Nos sigues? Por favor, si no es mucho pedir. 💛 Para ti es un clic, para nosotros es el empujón para seguir creando consejos gratis. ¡Gracias de corazón!\n📲 @be_happyapp\n#BeHappy #Gracias #España #ConsejosHogar",
      "pt": "Segue-nos? Por favor, se não for pedir muito. 💛 Para si é um clique, para nós é o empurrão para criar mais dicas grátis. Obrigado de coração!\n📲 @be_happyapp\n#BeHappy #Obrigado #Portugal #DicasParaCasa",
      "fr": "Vous nous suivez ? S’il vous plaît, si ce n’est pas trop demander. 💛 Pour vous, c’est un clic ; pour nous, c’est l’élan pour créer d’autres conseils gratuits. Merci du fond du cœur !\n📲 @be_happyapp\n#BeHappy #Merci #France #AstucesMaison"
    },
    "image": {
      "it": "app-y-redes/it/it-app-siguenos.png",
      "es": "app-y-redes/es/es-app-siguenos.png",
      "pt": "app-y-redes/pt/pt-app-siguenos.png",
      "fr": "app-y-redes/fr/fr-app-siguenos.png"
    }
  },
  {
    "id": "rosa",
    "title": "Cuidar una rosa",
    "use": "pagina",
    "text": {
      "it": "Foglie gialle? Salva la rosa.\n\n🔍 Possibile causa: poco ferro o troppa acqua.\n✅ Tocca la terra: se è bagnata, aspetta.\n✅ Asciutta? Dai ferro chelato.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #Giardinaggio #Piante #PolliceVerde #Italia",
      "es": "¿Hojas amarillas? Salva tu rosal.\n\n🔍 Posible causa: poco hierro o mucha agua.\n✅ Toca la tierra: si está mojada, espera.\n✅ ¿Seca? Aporta quelato de hierro.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Jardinería #Plantas #CuidaTusPlantas #España",
      "pt": "Folhas amarelas? Salve a roseira.\n\n🔍 Causa possível: pouco ferro ou água a mais.\n✅ Toque na terra: se molhada, espere.\n✅ Seca? Junte quelato de ferro.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Jardinagem #Plantas #DicasDeJardim #Portugal",
      "fr": "Feuilles jaunes ? Sauvez le rosier.\n\n🔍 Cause possible : peu de fer ou trop d’eau.\n✅ Touchez la terre : humide, attendez.\n✅ Sèche ? Apportez du fer chélaté.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Jardinage #Plantes #AstucesJardin #France"
    },
    "image": {
      "it": "averias/it/it-rosa.png",
      "es": "averias/es/es-rosa.png",
      "pt": "averias/pt/pt-rosa.png",
      "fr": "averias/fr/fr-rosa.png"
    }
  },
  {
    "id": "campana",
    "title": "Campana de cocina",
    "use": "pagina",
    "text": {
      "it": "La cappa non aspira?\n\n🔍 Possibile causa: filtri pieni o condotto ostruito.\n✅ Spegni i fornelli e arieggia.\n✅ Sgrassa i filtri.\n✅ Controlla il tubo di uscita.\n✅ Ancora fumo? Controlla il motore.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "¿La campana no aspira?\n\n🔍 Posible causa: filtros llenos o tubo obstruido.\n✅ Apaga el fuego y ventila.\n✅ Lava la grasa de los filtros.\n✅ Revisa el tubo de salida.\n✅ ¿Sigue igual? Mira el motor.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "O exaustor não aspira?\n\n🔍 Causa possível: filtros cheios ou tubo obstruído.\n✅ Apague o fogão e areje.\n✅ Lave a gordura dos filtros.\n✅ Veja o tubo de saída.\n✅ Continua? Veja o motor.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "La hotte n’aspire plus ?\n\n🔍 Cause possible : filtres pleins ou conduit bouché.\n✅ Éteignez le feu et aérez.\n✅ Dégraissez les filtres.\n✅ Vérifiez le conduit.\n✅ Toujours pareil ? Voyez le moteur.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-campana.png",
      "es": "averias/es/es-campana.png",
      "pt": "averias/pt/pt-campana.png",
      "fr": "averias/fr/fr-campana.png"
    }
  },
  {
    "id": "auto",
    "title": "Avería del coche",
    "use": "pagina",
    "text": {
      "it": "Fumo dal motore?\n\n🔍 Possibile causa: olio sul motore caldo.\n✅ Fermati e spegni il motore.\n✅ Aspetta che si raffreddi.\n✅ Controlla il livello dell’olio.\n✅ Non ripartire senza sapere.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #Auto #Officina #ConsigliAuto #Italia",
      "es": "¿Humo en el motor?\n\n🔍 Posible causa: aceite sobre el motor caliente.\n✅ Para y apaga el motor.\n✅ Espera a que se enfríe.\n✅ Mira el nivel de aceite.\n✅ No arranques sin saber qué es.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Coche #Mecánica #ConsejosCoche #España",
      "pt": "Fumo no motor?\n\n🔍 Causa possível: óleo no motor quente.\n✅ Pare e desligue o motor.\n✅ Espere que arrefeça.\n✅ Veja o nível do óleo.\n✅ Não arranque sem saber.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Carro #Mecânica #DicasAuto #Portugal",
      "fr": "De la fumée sous le capot ?\n\n🔍 Cause possible : huile sur moteur chaud.\n✅ Arrêtez-vous, coupez le moteur.\n✅ Laissez-le refroidir.\n✅ Vérifiez le niveau d’huile.\n✅ Ne repartez pas sans savoir.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Voiture #Mécanique #ConseilsAuto #France"
    },
    "image": {
      "it": "averias/it/it-auto.png",
      "es": "averias/es/es-auto.png",
      "pt": "averias/pt/pt-auto.png",
      "fr": "averias/fr/fr-auto.png"
    }
  },
  {
    "id": "usala",
    "title": "Cómo usarla",
    "use": "pagina",
    "text": {
      "it": "Fai la foto. Capisci il problema. Riparalo passo dopo passo. Quale guasto hai in casa in questo momento? Scrivilo nei commenti.\n👉 {enlace}\n#FaiDaTe #Idraulica #ConsigliCasa #Italia #BeHappy",
      "es": "Haz la foto. Entiende el problema. Arréglalo paso a paso. ¿Qué avería tienes ahora mismo en casa? Cuéntanosla en comentarios.\n👉 {enlace}\n#Bricolaje #Fontanería #ConsejosHogar #España #BeHappy",
      "pt": "Tire a foto. Perceba o problema. Repare passo a passo. Que avaria tem em casa neste momento? Conte-nos nos comentários.\n👉 {enlace}\n#Bricolage #Canalização #DicasParaCasa #Portugal #BeHappy",
      "fr": "Prenez la photo. Comprenez le problème. Réparez pas à pas. Quelle panne avez-vous chez vous en ce moment ? Dites-le en commentaire.\n👉 {enlace}\n#Bricolage #Plomberie #AstucesMaison #France #BeHappy"
    },
    "image": {
      "it": "app-y-redes/it/it-app-usala.png",
      "es": "app-y-redes/es/es-app-usala.png",
      "pt": "app-y-redes/pt/pt-app-usala.png",
      "fr": "app-y-redes/fr/fr-app-usala.png"
    }
  },
  {
    "id": "plaga",
    "title": "Plaga en las plantas",
    "use": "pagina",
    "text": {
      "it": "Piccoli insetti? Agisci oggi.\n\n🔍 Possibile causa: afidi.\n✅ Spruzza sapone molle diluito.\n✅ Ripeti dopo 7 giorni.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #Giardinaggio #Piante #PolliceVerde #Italia",
      "es": "¿Bichitos? Actúa hoy.\n\n🔍 Posible causa: pulgones.\n✅ Pulveriza jabón potásico.\n✅ Repite a los 7 días.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Jardinería #Plantas #CuidaTusPlantas #España",
      "pt": "Bichinhos? Aja já hoje.\n\n🔍 Causa possível: pulgões.\n✅ Pulverize sabão potássico.\n✅ Repita ao fim de 7 dias.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Jardinagem #Plantas #DicasDeJardim #Portugal",
      "fr": "Petites bêtes ? Agissez vite.\n\n🔍 Cause possible : pucerons.\n✅ Pulvérisez du savon noir.\n✅ Recommencez après 7 jours.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Jardinage #Plantes #AstucesJardin #France"
    },
    "image": {
      "it": "averias/it/it-plaga.png",
      "es": "averias/es/es-plaga.png",
      "pt": "averias/pt/pt-plaga.png",
      "fr": "averias/fr/fr-plaga.png"
    }
  },
  {
    "id": "wc",
    "title": "WC",
    "use": "pagina",
    "text": {
      "it": "Il WC perde acqua?\n\n🔍 Possibile causa: guarnizione della base usurata.\n✅ Chiudi il rubinetto del WC.\n✅ Asciuga e guarda da dove esce.\n✅ Il silicone nasconde, non ripara.\n✅ Cambia la guarnizione.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "¿El váter pierde agua?\n\n🔍 Posible causa: junta de la base gastada.\n✅ Cierra la llave del váter.\n✅ Seca y mira de dónde sale.\n✅ La silicona tapa, no arregla.\n✅ Cambia la junta.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "A sanita perde água?\n\n🔍 Causa possível: vedante da base gasto.\n✅ Feche a torneira da sanita.\n✅ Seque e veja de onde sai.\n✅ O silicone tapa, não repara.\n✅ Troque o vedante.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Les WC fuient ?\n\n🔍 Cause possible : joint du pied usé.\n✅ Fermez l’arrivée d’eau.\n✅ Séchez, cherchez l’origine.\n✅ Le silicone cache, sans réparer.\n✅ Changez le joint.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-wc.png",
      "es": "averias/es/es-wc.png",
      "pt": "averias/pt/pt-wc.png",
      "fr": "averias/fr/fr-wc.png"
    }
  },
  {
    "id": "pared",
    "title": "Pared",
    "use": "pagina",
    "text": {
      "it": "Una crepa che cresce?\n\n🔍 Possibile causa: movimento del muro o dell’intonaco.\n✅ Segna le estremità e scrivi la data.\n✅ Se si allarga, chiama un tecnico.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "¿Una grieta que crece?\n\n🔍 Posible causa: movimiento del muro o del yeso.\n✅ Marca los extremos y anota la fecha.\n✅ Si se abre más, llama a un técnico.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "Uma fenda que cresce?\n\n🔍 Causa possível: movimento da parede ou do reboco.\n✅ Marque as pontas e anote a data.\n✅ Se alargar, chame um técnico.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Une fissure qui grandit ?\n\n🔍 Cause possible : mouvement du mur ou de l’enduit.\n✅ Marquez les bouts et notez la date.\n✅ Si elle s’élargit, appelez un pro.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-pared.png",
      "es": "averias/es/es-pared.png",
      "pt": "averias/pt/pt-pared.png",
      "fr": "averias/fr/fr-pared.png"
    }
  },
  {
    "id": "videos",
    "title": "Vídeos",
    "use": "pagina",
    "text": {
      "it": "Su TikTok e YouTube trovi video con guasti veri, le cause e le soluzioni. Iscriviti: la prossima volta saprai già cosa fare.\n📲 @be_happyapp\n#TikTokItalia #YouTubeItalia #FaiDaTe #ImparaConTikTok #BeHappy",
      "es": "En TikTok y YouTube tienes vídeos con averías reales, sus causas y sus soluciones. Suscríbete: la próxima vez ya sabrás qué hacer.\n📲 @be_happyapp\n#TikTokEspaña #YouTubeEspaña #Bricolaje #AprendeEnTikTok #BeHappy",
      "pt": "No TikTok e no YouTube há vídeos com avarias reais, as causas e as soluções. Subscreva: da próxima vez já saberá o que fazer.\n📲 @be_happyapp\n#TikTokPortugal #YouTubePortugal #Bricolage #BeHappy",
      "fr": "Sur TikTok et YouTube, retrouvez des vidéos avec de vraies pannes, leurs causes et leurs solutions. Abonnez-vous : la prochaine fois, vous saurez quoi faire.\n📲 @be_happyapp\n#TikTokFrance #YouTubeFrance #Bricolage #BeHappy"
    },
    "image": {
      "it": "app-y-redes/it/it-app-videos.png",
      "es": "app-y-redes/es/es-app-videos.png",
      "pt": "app-y-redes/pt/pt-app-videos.png",
      "fr": "app-y-redes/fr/fr-app-videos.png"
    }
  },
  {
    "id": "enchufe",
    "title": "Enchufe",
    "use": "pagina",
    "text": {
      "it": "Presa bruciata. Non toccarla.\n\n🔍 Possibile causa: contatto lento che si surriscalda.\n✅ Stacca la corrente.\n✅ Non usare la presa.\n✅ Chiama un elettricista.\n\n📸 Fai una foto e Be Happy ti dice cosa fare. Prove gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#BeHappy #FaiDaTe #RiparazioniCasa #ConsigliCasa #Italia",
      "es": "Enchufe quemado. No lo toques.\n\n🔍 Posible causa: contacto flojo que se calienta.\n✅ Corta la corriente.\n✅ No uses el enchufe.\n✅ Llama a un electricista.\n\n📸 Haz una foto y Be Happy te dice qué hacer. Pruebas gratis con tu inscripción gratuita.\n👉 {enlace}\n#BeHappy #Bricolaje #ReparacionesHogar #ConsejosHogar #España",
      "pt": "Tomada queimada. Não lhe toque.\n\n🔍 Causa possível: contacto solto que aquece.\n✅ Corte a corrente.\n✅ Não use a tomada.\n✅ Chame um eletricista.\n\n📸 Tire uma foto e a Be Happy diz o que fazer. Testes grátis com a sua inscrição gratuita.\n👉 {enlace}\n#BeHappy #Bricolage #ReparaçõesEmCasa #DicasParaCasa #Portugal",
      "fr": "Prise brûlée. N’y touchez pas.\n\n🔍 Cause possible : contact desserré qui chauffe.\n✅ Coupez le courant.\n✅ N’utilisez plus la prise.\n✅ Appelez un électricien.\n\n📸 Prenez une photo et Be Happy vous dit quoi faire. Essais gratuits avec votre inscription gratuite.\n👉 {enlace}\n#BeHappy #Bricolage #RéparationMaison #AstucesMaison #France"
    },
    "image": {
      "it": "averias/it/it-enchufe.png",
      "es": "averias/es/es-enchufe.png",
      "pt": "averias/pt/pt-enchufe.png",
      "fr": "averias/fr/fr-enchufe.png"
    }
  },
  {
    "id": "pruebala",
    "title": "Pruébala gratis",
    "use": "pagina",
    "text": {
      "it": "Niente da scaricare: si apre nel browser, da telefono o PC. Provala gratis con la tua iscrizione gratuita.\n👉 {enlace}\n#ProvaGratis #CasaItalia #FaiDaTe #BeHappy",
      "es": "Sin descargas: se abre en el navegador, en móvil o PC. Pruébala gratis con tu inscripción gratuita.\n👉 {enlace}\n#PruebaGratis #HogarEspaña #Bricolaje #BeHappy",
      "pt": "Sem downloads: abre no navegador, no telemóvel ou no PC. Experimente grátis com a sua inscrição gratuita.\n👉 {enlace}\n#TesteGrátis #CasaPortugal #Bricolage #BeHappy",
      "fr": "Sans téléchargement : elle s’ouvre dans le navigateur, sur mobile ou PC. Essayez-la gratuitement avec votre inscription gratuite.\n👉 {enlace}\n#EssaiGratuit #MaisonFrance #Bricolage #BeHappy"
    },
    "image": {
      "it": "app-y-redes/it/it-app-pruebala.png",
      "es": "app-y-redes/es/es-app-pruebala.png",
      "pt": "app-y-redes/pt/pt-app-pruebala.png",
      "fr": "app-y-redes/fr/fr-app-pruebala.png"
    }
  }
];
