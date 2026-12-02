(function registerTxtReaderServiceWorker() {
  'use strict';
  var PASS = 'v638-service-worker-update-coordination-pass';
  var PACKAGE_BUILD = 'rebuild-v1222';
  var scriptNode = document.currentScript;
  function normalizeBuild(value) {
    value = String(value || '');
    return /^rebuild-v\d+$/.test(value) ? value : '';
  }
  function normalizeRevision(value) {
    return /^[a-f0-9]{12}$/.test(String(value || '')) ? String(value) : '';
  }
  function buildFromScriptNode() {
    try {
      var src = new URL(String(scriptNode && scriptNode.src || ''), location.href);
      return normalizeBuild(src.searchParams.get('entryBuild') || src.searchParams.get('v'));
    } catch (_) { return ''; }
  }
  var PAGE_BUILD = buildFromScriptNode() || normalizeBuild(document.body && document.body.dataset && document.body.dataset.buildVersion) || PACKAGE_BUILD;
  var TARGET_BUILD = PAGE_BUILD;
  var WORKER_URL = '/sw-' + TARGET_BUILD + '.js';
  var SILENT_UPDATE_UI = !!(scriptNode && scriptNode.dataset && scriptNode.dataset.updateUi === 'silent');
  if (SILENT_UPDATE_UI) document.documentElement.dataset.serviceWorkerUi = 'silent';
  var IS_LIBRARY_PAGE = /^\/library(?:-rebuild-v\d+)?\.html$/.test(location.pathname);
  var IS_LOCAL_APP_PAGE = /^\/local-(?:library|reader)\.html$/.test(location.pathname);
  var ENTRY_COORDINATOR = /[?&]entryBuild=rebuild-v\d+(?:&|$)/.test(scriptNode?.src || '');
  var IS_SERVER_READER_PAGE = ENTRY_COORDINATOR && /^\/(?:site|mobile)\.html$/.test(location.pathname);
  var IS_METADATA_PAGE = ENTRY_COORDINATOR && location.pathname === '/metadata.html';
  var IS_GATED_ENTRY_PAGE = IS_LIBRARY_PAGE || IS_SERVER_READER_PAGE || IS_METADATA_PAGE;
  function entryLanguageId() {
    var id = document.documentElement.dataset.siteLanguage || '';
    try {
      if (IS_LOCAL_APP_PAGE) {
        var local = localStorage.getItem('txtReaderOfflineLanguage');
        if (local && local !== 'follow') id = local;
      }
      id = id || localStorage.getItem('txtReaderSiteLanguageResolved') || '';
    } catch (_) {}
    id = String(id || navigator.language || document.documentElement.lang || 'ko').toLowerCase().replace(/^site:/,'');
    if (id.startsWith('zh')) return /tw|hk|mo|hant/.test(id) ? 'zh-tw' : 'zh-cn';
    if (id.startsWith('pt')) return 'pt-br';
    return id.split('-')[0];
  }
  function translateEntryMessage(source) {
    var id = entryLanguageId();
    if (id === 'ko') return source;
    var keys = ["서재를 불러오는 중입니다.","연결이 느립니다. 이 화면에서 계속 기다릴 수 있습니다.","본문을 불러오는 중입니다.","본문을 열지 못했습니다","온라인에서 다시 열어 오프라인 앱 준비를 완료해 주세요.","연결이 지연되었거나 불러오기에 실패했습니다. 다시 시도하거나 서재로 돌아갈 수 있습니다.","다시 시도","서재로 돌아가기","자세히 보기","로컬 서재","연결이 느립니다. 메타데이터 화면을 계속 불러오는 중입니다.","메타데이터 화면을 불러오지 못했습니다. 서버 연결을 확인한 뒤 다시 시도해 주세요.","메타데이터 화면을 불러오지 못했습니다.","메타데이터 시작 파일을 불러오지 못했습니다.","리더 시작 파일을 불러오지 못했습니다.","서버 연결을 확인해 주세요.","리더의 오프라인 파일을 확인하지 못했습니다."]; // Early language keys.
    var rows = {
      "en":["Loading the library.","The connection is slow. You can keep waiting on this screen.","Loading the text.","Could not open text","Open the page online again to finish preparing the offline app.","Loading timed out or failed. Try again or return to the library.","Retry","Back to library","View details","Local library","The connection is slow. The metadata page is still loading.","Could not load metadata. Check your server connection and try again.","Could not load the metadata page.","Could not load the files needed to open the metadata page.","Could not load the files needed to open the reader.","Check the server connection.","Could not verify the reader's offline files."],
      "ar":["جارٍ تحميل المكتبة.","الاتصال بطيء. يمكنك الاستمرار في الانتظار على هذه الشاشة.","جارٍ تحميل النص.","لا يمكن فتح النص","افتح الصفحة عبر الإنترنت مرة أخرى لإنهاء إعداد التطبيق غير المتصل بالإنترنت.","تأخر التحميل أو تعذّر إكماله. حاول مرة أخرى أو عُد إلى المكتبة.","إعادة المحاولة","العودة إلى المكتبة","عرض التفاصيل","المكتبة المحلية","الاتصال بطيء. لا تزال صفحة البيانات التعريفية قيد التحميل.","تعذّر تحميل صفحة البيانات الوصفية. تحقّق من الاتصال بالخادم وحاول مرة أخرى.","تعذر تحميل صفحة بيانات التعريف.","تعذر تحميل الملفات المطلوبة لفتح صفحة بيانات التعريف.","تعذر تحميل الملفات المطلوبة لفتح القارئ.","تحقق من اتصال الخادم.","تعذر التحقق من ملفات القارئ غير المتصلة بالإنترنت."],
      "cs":["Načítání knihovny.","Připojení je pomalé. Na této obrazovce můžete dál čekat.","Načítání textu.","Nedokázal otevřít text.","Otevřete stránku znovu online a dokončete přípravu offline aplikace.","Načítání se zpozdilo nebo se nezdařilo. Zkuste to znovu nebo se vraťte do knihovny.","Zkusit znovu","Zpátky do knihovny.","Zobrazit podrobnosti","Místní knihovna","Připojení je pomalé. Stránka metadat se stále načítá.","Stránku s metadaty se nepodařilo načíst. Zkontrolujte připojení k serveru a zkuste to znovu.","Stránku metadat nelze načíst.","Nelze načíst soubory potřebné k otevření stránky metadat.","Nelze načíst soubory potřebné k otevření čtečky.","Zkontrolujte připojení k serveru.","Nelze ověřit offline soubory čtečky."],
      "de":["Laden der Bibliothek.","Die Verbindung ist langsam. Auf diesem Bildschirm können Sie weiter warten.","Laden des Textes.","Der Text konnte nicht geöffnet werden.","Öffnen Sie die Seite erneut online, um die Vorbereitung der Offline-App abzuschließen.","Das Laden verzögert sich oder ist fehlgeschlagen. Versuchen Sie es erneut oder kehren Sie zur Bibliothek zurück.","Erneut versuchen","Zurück in die Bibliothek.","Details anzeigen","Lokale Bibliothek","Die Verbindung ist langsam. Die Metadatenseite wird noch geladen.","Die Metadatenseite konnte nicht geladen werden. Prüfen Sie die Serververbindung und versuchen Sie es erneut.","Die Metadatenseite konnte nicht geladen werden.","Die zum Öffnen der Metadatenseite erforderlichen Dateien konnten nicht geladen werden.","Die zum Öffnen des Readers erforderlichen Dateien konnten nicht geladen werden.","Überprüfen Sie die Serververbindung.","Die Offlinedateien des Readers konnten nicht überprüft werden."],
      "el":["Φόρτωση της βιβλιοθήκης.","Η σύνδεση είναι αργή. Μπορείτε να συνεχίσετε να περιμένετε σε αυτήν την οθόνη.","Φόρτωση κειμένου.","Δεν μπόρεσα να ανοίξω κείμενο","Ανοίξτε ξανά τη σελίδα online για να ολοκληρώσετε την προετοιμασία της εφαρμογής εκτός σύνδεσης.","Η φόρτωση καθυστέρησε ή απέτυχε. Δοκιμάστε ξανά ή επιστρέψτε στη βιβλιοθήκη.","Δοκιμή ξανά","Πίσω στη βιβλιοθήκη.","Δείτε λεπτομέρειες","Τοπική βιβλιοθήκη","Η σύνδεση είναι αργή. Η σελίδα μεταδεδομένων εξακολουθεί να φορτώνεται.","Δεν ήταν δυνατή η φόρτωση της σελίδας μεταδεδομένων. Ελέγξτε τη σύνδεση με τον διακομιστή και δοκιμάστε ξανά.","Δεν ήταν δυνατή η φόρτωση της σελίδας μεταδεδομένων.","Δεν ήταν δυνατή η φόρτωση των αρχείων που απαιτούνται για το άνοιγμα της σελίδας μεταδεδομένων.","Δεν ήταν δυνατή η φόρτωση των αρχείων που απαιτούνται για το άνοιγμα του προγράμματος ανάγνωσης.","Ελέγξτε τη σύνδεση διακομιστή.","Δεν ήταν δυνατή η επαλήθευση των αρχείων εκτός σύνδεσης του αναγνώστη."],
      "es":["Cargando la biblioteca.","La conexión es lenta. Puedes seguir esperando en esta pantalla.","Cargando el texto.","No se pudo abrir el texto.","Abra la página en línea nuevamente para terminar de preparar la aplicación sin conexión.","La carga se ha retrasado o ha fallado. Vuelve a intentarlo o regresa a la biblioteca.","Reintentar","De vuelta a la biblioteca.","Ver detalles","Biblioteca local","La conexión es lenta. La página de metadatos aún se está cargando.","No se pudo cargar la página de metadatos. Comprueba la conexión con el servidor y vuelve a intentarlo.","No se pudo cargar la página de metadatos.","No se pudieron cargar los archivos necesarios para abrir la página de metadatos.","No se pudieron cargar los archivos necesarios para abrir el lector.","Verifique la conexión del servidor.","No se pudieron verificar los archivos sin conexión del lector."],
      "fr":["Chargement de la bibliothèque.","La connexion est lente. Vous pouvez continuer à attendre sur cet écran.","Chargement du texte.","Impossible d’ouvrir le texte.","Ouvrez à nouveau la page en ligne pour terminer la préparation de l'application hors ligne.","Le chargement a pris du retard ou a échoué. Réessayez ou retournez à la bibliothèque.","Réessayer","Retour à la bibliothèque","Afficher les détails","Bibliothèque locale","La connexion est lente. La page de métadonnées est toujours en cours de chargement.","Impossible de charger la page des métadonnées. Vérifiez la connexion au serveur et réessayez.","Impossible de charger la page de métadonnées.","Impossible de charger les fichiers nécessaires pour ouvrir la page de métadonnées.","Impossible de charger les fichiers nécessaires à l'ouverture du lecteur.","Vérifiez la connexion au serveur.","Impossible de vérifier les fichiers hors ligne du lecteur."],
      "hi":["लाइब्रेरी लोड हो रही है.","कनेक्शन धीमा है. आप इस स्क्रीन पर प्रतीक्षा करते रह सकते हैं.","पाठ लोड हो रहा है.","पाठ नहीं खोल सका","ऑफ़लाइन ऐप की तैयारी पूरी करने के लिए फिर से ऑनलाइन पेज खोलें।","लोड होने में देरी हुई या लोड नहीं हो सका। फिर से कोशिश करें या लाइब्रेरी में लौटें।","फिर से प्रयास करें","पुस्तकालय में वापस","विवरण देखें","स्थानीय लाइब्रेरी","कनेक्शन धीमा है. मेटाडेटा पृष्ठ अभी भी लोड हो रहा है.","मेटाडेटा पेज लोड नहीं हो सका। सर्वर कनेक्शन की जाँच करें और फिर से कोशिश करें।","मेटाडेटा पृष्ठ लोड नहीं हो सका.","मेटाडेटा पृष्ठ खोलने के लिए आवश्यक फ़ाइलें लोड नहीं की जा सकीं.","रीडर खोलने के लिए आवश्यक फ़ाइलें लोड नहीं की जा सकीं.","सर्वर कनेक्शन की जाँच करें.","पाठक की ऑफ़लाइन फ़ाइलों को सत्यापित नहीं किया जा सका."],
      "id":["Memuat perpustakaan.","Koneksinya lambat. Anda dapat terus menunggu di layar ini.","Memuat teks.","Tidak bisa membuka teks","Buka kembali halaman online untuk menyelesaikan persiapan aplikasi offline.","Pemuatan tertunda atau gagal. Coba lagi atau kembali ke pustaka.","Coba lagi","Kembali ke perpustakaan","Lihat detailnya","Perpustakaan lokal","Koneksinya lambat. Halaman metadata masih dimuat.","Halaman metadata tidak dapat dimuat. Periksa koneksi ke server dan coba lagi.","Tidak dapat memuat halaman metadata.","Tidak dapat memuat file yang diperlukan untuk membuka halaman metadata.","Tidak dapat memuat file yang diperlukan untuk membuka pembaca.","Periksa koneksi server.","Tidak dapat memverifikasi file offline pembaca."],
      "it":["Caricamento della libreria.","La connessione è lenta. Puoi continuare ad attendere su questa schermata.","Caricamento del testo.","Non è stato possibile aprire il testo","Aprire nuovamente la pagina online per completare la preparazione dell'app offline.","Il caricamento è in ritardo o non è riuscito. Riprova o torna alla libreria.","Riprova","Torna alla biblioteca.","Visualizza i dettagli","Biblioteca locale","La connessione è lenta. La pagina dei metadati è ancora in caricamento.","Impossibile caricare la pagina dei metadati. Controlla la connessione al server e riprova.","Impossibile caricare la pagina dei metadati.","Impossibile caricare i file necessari per aprire la pagina dei metadati.","Impossibile caricare i file necessari per aprire il lettore.","Controlla la connessione al server.","Impossibile verificare i file offline del lettore."],
      "ja":["ライブラリをロードしています。","接続が遅いです。この画面でそのままお待ちください。","本文を読み込み中です。","本文を開けませんでした","オンラインでページを再度開き、オフライン アプリの準備を完了します。","読み込みが遅れているか、失敗しました。再試行するか、本棚に戻ってください。","再試行","ライブラリに戻る","詳細を見る","ローカル本棚","接続が遅いです。メタデータ ページはまだ読み込み中です。","メタデータ画面を読み込めませんでした。サーバーとの接続を確認して、もう一度お試しください。","メタデータ ページを読み込めませんでした。","メタデータ ページを開くために必要なファイルをロードできませんでした。","リーダーを開くために必要なファイルをロードできませんでした。","サーバー接続を確認してください。","リーダーのオフライン ファイルを確認できませんでした。"],
      "ms":["Memuatkan perpustakaan.","Sambungannya perlahan. Anda boleh terus menunggu di skrin ini.","Memuatkan teks.","Tidak dapat membuka teks","Buka halaman dalam talian sekali lagi untuk menyelesaikan penyediaan apl luar talian.","Pemuatan tertangguh atau gagal. Cuba lagi atau kembali ke pustaka.","Cuba lagi","Kembali ke perpustakaan.","Lihat butiran","Perpustakaan setempat","Sambungannya perlahan. Halaman metadata masih dimuatkan.","Halaman metadata tidak dapat dimuatkan. Semak sambungan ke pelayan dan cuba lagi.","Tidak dapat memuatkan halaman metadata.","Tidak dapat memuatkan fail yang diperlukan untuk membuka halaman metadata.","Tidak dapat memuatkan fail yang diperlukan untuk membuka pembaca.","Semak sambungan pelayan.","Tidak dapat mengesahkan fail luar talian pembaca."],
      "nl":["De bibliotheek laden.","De verbinding is traag. Op dit scherm kunt u blijven wachten.","De tekst laden.","Kan geen tekst openen","Open de pagina opnieuw online om het voorbereiden van de offline app te voltooien.","Het laden is vertraagd of mislukt. Probeer het opnieuw of ga terug naar de bibliotheek.","Opnieuw proberen","Terug naar de bibliotheek.","Bekijk details","Lokale bibliotheek","De verbinding is traag. De metadatapagina wordt nog steeds geladen.","De metadatapagina kon niet worden geladen. Controleer de verbinding met de server en probeer het opnieuw.","Kan de metadatapagina niet laden.","Kan de bestanden die nodig zijn om de metagegevenspagina te openen niet laden.","Kon de bestanden die nodig zijn om de lezer te openen niet laden.","Controleer de serververbinding.","Kan de offline bestanden van de lezer niet verifiëren."],
      "pl":["Ładowanie biblioteki.","Połączenie jest powolne. Możesz dalej czekać na tym ekranie.","Ładowanie tekstu.","Nie mogłem otworzyć tekstu","Otwórz ponownie stronę online, aby dokończyć przygotowywanie aplikacji offline.","Wczytywanie się opóźnia lub nie powiodło się. Spróbuj ponownie lub wróć do biblioteki.","Spróbuj ponownie","Wracam do biblioteki.","Zobacz szczegóły","Biblioteka lokalna","Połączenie jest powolne. Strona metadanych wciąż się ładuje.","Nie udało się wczytać strony metadanych. Sprawdź połączenie z serwerem i spróbuj ponownie.","Nie można wczytać strony metadanych.","Nie można załadować plików potrzebnych do otwarcia strony metadanych.","Nie można załadować plików potrzebnych do otwarcia czytnika.","Sprawdź połączenie z serwerem.","Nie można zweryfikować plików offline czytnika."],
      "pt-br":["Carregando a biblioteca.","A conexão está lenta. Você pode continuar esperando nesta tela.","Carregando o texto.","Não consegui abrir texto","Abra a página online novamente para terminar de preparar o aplicativo offline.","O carregamento está demorando ou falhou. Tente novamente ou volte à biblioteca.","Tentar novamente","De volta à biblioteca.","Ver detalhes","Biblioteca local","A conexão está lenta. A página de metadados ainda está carregando.","Não foi possível carregar a página de metadados. Verifique a conexão com o servidor e tente novamente.","Não foi possível carregar a página de metadados.","Não foi possível carregar os arquivos necessários para abrir a página de metadados.","Não foi possível carregar os arquivos necessários para abrir o leitor.","Verifique a conexão do servidor.","Não foi possível verificar os arquivos off-line do leitor."],
      "ro":["Se încarcă biblioteca.","Conexiunea este lentă. Puteți continua să așteptați pe acest ecran.","Se încarcă textul.","Nu am putut deschide textul","Deschideți pagina online din nou pentru a finaliza pregătirea aplicației offline.","Încărcarea a întârziat sau a eșuat. Încearcă din nou sau revino la bibliotecă.","Reîncearcă","Înapoi la bibliotecă.","Vezi detalii","Bibliotecă locală","Conexiunea este lentă. Pagina de metadate încă se încarcă.","Pagina de metadate nu s-a putut încărca. Verifică conexiunea la server și încearcă din nou.","Pagina de metadate nu a putut fi încărcată.","Nu s-au putut încărca fișierele necesare pentru a deschide pagina de metadate.","Nu s-au putut încărca fișierele necesare pentru a deschide cititorul.","Verificați conexiunea la server.","Nu s-au putut verifica fișierele offline ale cititorului."],
      "ru":["Загрузка библиотеки.","Соединение медленное. Вы можете продолжать ждать на этом экране.","Загрузка текста.","Не удалось открыть текст","Снова откройте страницу онлайн, чтобы завершить подготовку автономного приложения.","Загрузка задерживается или завершилась ошибкой. Повторите попытку или вернитесь в библиотеку.","Повторить","Возвращение в библиотеку","Посмотреть детали","Локальная библиотека","Соединение медленное. Страница метаданных все еще загружается.","Не удалось загрузить страницу метаданных. Проверьте подключение к серверу и повторите попытку.","Не удалось загрузить страницу метаданных.","Не удалось загрузить файлы, необходимые для открытия страницы метаданных.","Не удалось загрузить файлы, необходимые для открытия ридера.","Проверьте соединение с сервером.","Не удалось проверить автономные файлы читателя."],
      "sv":["Laddar biblioteket.","Anslutningen är långsam. Du kan fortsätta vänta på den här skärmen.","Laddar texten.","Kan inte öppna text","Öppna sidan online igen för att slutföra förberedelserna för offlineappen.","Inläsningen är fördröjd eller har misslyckats. Försök igen eller gå tillbaka till biblioteket.","Försök igen","Tillbaka till biblioteket","Visa detaljer","Lokalt bibliotek","Anslutningen är långsam. Metadatasidan laddas fortfarande.","Det gick inte att läsa in metadatasidan. Kontrollera anslutningen till servern och försök igen.","Det gick inte att läsa in metadatasidan.","Det gick inte att ladda filerna som behövs för att öppna metadatasidan.","Det gick inte att ladda de filer som behövs för att öppna läsaren.","Kontrollera serveranslutningen.","Det gick inte att verifiera läsarens offlinefiler."],
      "th":["กำลังโหลดห้องสมุด","การเชื่อมต่อช้า คุณสามารถรอบนหน้าจอนี้ต่อไปได้","กำลังโหลดข้อความ","ไม่สามารถเปิดข้อความได้","เปิดเพจออนไลน์อีกครั้งเพื่อเตรียมแอปออฟไลน์ให้เสร็จสิ้น","การโหลดล่าช้าหรือล้มเหลว ลองอีกครั้งหรือกลับไปที่คลังหนังสือ","ลองอีกครั้ง","กลับไปที่ห้องสมุด","ดูรายละเอียด","คลังหนังสือในเครื่อง","การเชื่อมต่อช้า หน้าข้อมูลเมตายังคงโหลดอยู่","ไม่สามารถโหลดหน้าข้อมูลเมตาได้ ตรวจสอบการเชื่อมต่อกับเซิร์ฟเวอร์แล้วลองอีกครั้ง","ไม่สามารถโหลดหน้าข้อมูลเมตาได้","ไม่สามารถโหลดไฟล์ที่จำเป็นในการเปิดหน้าข้อมูลเมตา","ไม่สามารถโหลดไฟล์ที่จำเป็นในการเปิดเครื่องอ่านได้","ตรวจสอบการเชื่อมต่อเซิร์ฟเวอร์","ไม่สามารถตรวจสอบไฟล์ออฟไลน์ของผู้อ่านได้"],
      "tr":["Kütüphane yükleniyor.","Bağlantı yavaş. Bu ekranda beklemeye devam edebilirsiniz.","Metin yükleniyor.","Metni açamadım.","Çevrimdışı uygulamayı hazırlamayı tamamlamak için sayfayı tekrar çevrimiçi açın.","Yükleme gecikti veya başarısız oldu. Tekrar deneyin ya da kitaplığa dönün.","Tekrar dene","Kütüphaneye geri dön.","Ayrıntıları görüntüle","Yerel kitaplık","Bağlantı yavaş. Meta veri sayfası hâlâ yükleniyor.","Meta veri sayfası yüklenemedi. Sunucu bağlantısını kontrol edip tekrar deneyin.","Meta veri sayfası yüklenemedi.","Meta veri sayfasını açmak için gereken dosyalar yüklenemedi.","Okuyucuyu açmak için gereken dosyalar yüklenemedi.","Sunucu bağlantısını kontrol edin.","Okuyucunun çevrimdışı dosyaları doğrulanamadı."],
      "uk":["Завантаження бібліотеки.","З'єднання повільне. Ви можете продовжувати чекати на цьому екрані.","Завантаження тексту.","Не вдалося відкрити текст","Знову відкрийте сторінку онлайн, щоб завершити підготовку офлайн-програми.","Завантаження затримується або не вдалося. Спробуйте ще раз або поверніться до бібліотеки.","Повторити","Повернімося до бібліотеки.","Переглянути деталі","Локальна бібліотека","З'єднання повільне. Сторінка метаданих все ще завантажується.","Не вдалося завантажити сторінку метаданих. Перевірте з’єднання із сервером і спробуйте ще раз.","Не вдалося завантажити сторінку метаданих.","Не вдалося завантажити файли, необхідні для відкриття сторінки метаданих.","Не вдалося завантажити файли, необхідні для відкриття програми читання.","Перевірте підключення до сервера.","Не вдалося перевірити офлайн-файли читача."],
      "vi":["Đang tải thư viện.","Kết nối chậm. Bạn có thể tiếp tục chờ đợi trên màn hình này.","Đang tải văn bản.","Không thể mở văn bản","Mở lại trang trực tuyến để hoàn tất việc chuẩn bị ứng dụng ngoại tuyến.","Quá trình tải bị chậm hoặc thất bại. Hãy thử lại hoặc quay về thư viện.","Thử lại","Trở lại thư viện.","Xem chi tiết","Thư viện cục bộ","Kết nối chậm. Trang siêu dữ liệu vẫn đang tải.","Không thể tải trang siêu dữ liệu. Hãy kiểm tra kết nối với máy chủ rồi thử lại.","Không thể tải trang siêu dữ liệu.","Không thể tải các tệp cần thiết để mở trang siêu dữ liệu.","Không thể tải các tập tin cần thiết để mở trình đọc.","Kiểm tra kết nối máy chủ.","Không thể xác minh các tệp ngoại tuyến của người đọc."],
      "zh-cn":["加载库。","连接速度很慢。您可以在此屏幕上继续等待。","正在加载文本。","无法打开文本","再次在线打开页面以完成离线应用程序的准备。","加载延迟或失败。请重试或返回书架。","重试","返回书架","查看详情","本地书库","连接速度很慢。元数据页面仍在加载中。","无法加载元数据页面。请检查与服务器的连接后重试。","无法加载元数据页面。","无法加载打开元数据页面所需的文件。","无法加载打开阅读器所需的文件。","检查服务器连接。","无法验证读者的脱机文件。"],
      "zh-tw":["載入庫。","連線速度很慢。您可以在此畫面上繼續等待。","正在載入文字。","無法開啟文字","再次在線開啟頁面以完成離線應用程式的準備。","載入延遲或失敗。請重試或返回書架。","重試","返回書架","看詳情","本機書庫","連線速度很慢。元資料頁面仍在載入中。","無法載入中繼資料頁面。請檢查與伺服器的連線後重試。","無法載入元資料頁面。","無法載入開啟元資料頁面所需的檔案。","無法載入開啟閱讀器所需的檔案。","檢查伺服器連接。","無法驗證讀者的離線文件。"]
    }; // Early language rows.
    var index = keys.indexOf(source);
    return (rows[id] || rows.en)[index] || source;
  }
  if (IS_GATED_ENTRY_PAGE || IS_LOCAL_APP_PAGE) window.__TXT_READER_TRANSLATE_ENTRY__ = translateEntryMessage;
  var ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS = 120000;
  var RELEASE_AUTHORIZATION_TIMEOUT_MS = 45000;
  var pageAssetRevision = IS_GATED_ENTRY_PAGE
    ? normalizeRevision(document.querySelector('meta[name="txt-reader-entry-revision"]')?.content)
      || /\/asset-revisions\/([a-f0-9]{12})\//.exec(document.querySelector('link[data-update-banner-critical]')?.href || '')?.[1] || ''
    : '';
  var preparationWorker = null;
  var firstPreparation = null;
  function offlinePreparationWorker() {
    if (pageAssetRevision) return preparationWorker?.state !== 'redundant' ? preparationWorker : null;
    return controllerBuild() === PAGE_BUILD ? navigator.serviceWorker.controller : null;
  }
  function installLibraryEntryGuard() {
    if (!IS_LIBRARY_PAGE) return;
    var failed = false, finished = false, recovering = false, paused = false, recoveryController = null, timer = 0, offlinePrecacheTimer = 0, hidden = [];
    var labels;
    function language() {
      if (!labels) labels = {"ko":{"title":"서재를 불러오지 못했습니다.","message":"연결이 지연되었거나 화면 파일을 불러오지 못했습니다. 다시 시도해 주세요.","retry":"다시 시도","detail":"상세"},"en":{"title":"Could not load the library.","message":"The connection was delayed or a page file could not be loaded. Please try again.","retry":"Retry","detail":"Details"},"it":{"title":"Impossibile caricare la libreria.","message":"La connessione è in ritardo oppure non è stato possibile caricare un file della pagina. Riprova.","retry":"Riprova","detail":"Dettagli"},"el":{"title":"Δεν ήταν δυνατή η φόρτωση της βιβλιοθήκης.","message":"Η σύνδεση καθυστέρησε ή δεν ήταν δυνατή η φόρτωση ενός αρχείου σελίδας. Δοκιμάστε ξανά.","retry":"Δοκιμή ξανά","detail":"Πληροφορίες"},"zh-cn":{"title":"无法加载书架。","message":"连接延迟或无法加载页面文件。请重试。","retry":"重试","detail":"详细信息"},"zh-tw":{"title":"無法載入書架。","message":"連線延遲或無法載入頁面檔案。請重試。","retry":"重試","detail":"詳細資訊"},"nl":{"title":"De bibliotheek kon niet worden geladen.","message":"De verbinding is vertraagd of een paginabestand kon niet worden geladen. Probeer het opnieuw.","retry":"Opnieuw proberen","detail":"Detail"},"ro":{"title":"Biblioteca nu a putut fi încărcată.","message":"Conexiunea a întârziat sau un fișier al paginii nu a putut fi încărcat. Încercați din nou.","retry":"Reîncearcă","detail":"Detalii"},"ar":{"title":"تعذّر تحميل المكتبة.","message":"تأخر الاتصال أو تعذّر تحميل ملف الصفحة. يُرجى المحاولة مجددًا.","retry":"إعادة المحاولة","detail":"تفاصيل"},"es":{"title":"No se pudo cargar la biblioteca.","message":"La conexión se ha retrasado o no se ha podido cargar un archivo de la página. Vuelve a intentarlo.","retry":"Reintentar","detail":"Detalles"},"th":{"title":"ไม่สามารถโหลดห้องสมุดได้","message":"การเชื่อมต่อล่าช้าหรือไม่สามารถโหลดไฟล์หน้าเว็บได้ โปรดลองอีกครั้ง","retry":"ลองอีกครั้ง","detail":"รายละเอียด"},"vi":{"title":"Không thể tải thư viện.","message":"Kết nối bị chậm hoặc không thể tải tệp trang. Vui lòng thử lại.","retry":"Thử lại","detail":"Chi tiết"},"hi":{"title":"लाइब्रेरी लोड नहीं हो सकी।","message":"कनेक्शन में देरी हुई या पेज की कोई फ़ाइल लोड नहीं हो सकी। कृपया फिर कोशिश करें।","retry":"फिर से प्रयास करें","detail":"विवरण"},"ja":{"title":"本棚を読み込めませんでした。","message":"接続が遅れているか、画面のファイルを読み込めませんでした。もう一度お試しください。","retry":"再試行","detail":"詳細"},"sv":{"title":"Det gick inte att läsa in biblioteket.","message":"Anslutningen fördröjdes eller en sidfil kunde inte läsas in. Försök igen.","retry":"Försök igen","detail":"Detaljer"},"tr":{"title":"Kütüphane yüklenemedi.","message":"Bağlantı gecikti veya bir sayfa dosyası yüklenemedi. Lütfen yeniden deneyin.","retry":"Tekrar dene","detail":"Detaylar"},"fr":{"title":"Impossible de charger la bibliothèque.","message":"La connexion a pris du retard ou un fichier de la page n’a pas pu être chargé. Réessayez.","retry":"Réessayer","detail":"Détails"},"pl":{"title":"Nie udało się wczytać biblioteki.","message":"Połączenie jest opóźnione lub nie udało się wczytać pliku strony. Spróbuj ponownie.","retry":"Spróbuj ponownie","detail":"Szczegóły"},"pt-br":{"title":"Não foi possível carregar a biblioteca.","message":"A conexão demorou ou um arquivo da página não pôde ser carregado. Tente novamente.","retry":"Tentar novamente","detail":"Detalhes"},"de":{"title":"Die Bibliothek konnte nicht geladen werden.","message":"Die Verbindung ist verzögert oder eine Seitendatei konnte nicht geladen werden. Bitte versuchen Sie es erneut.","retry":"Erneut versuchen","detail":"Einzelheiten"},"ru":{"title":"Не удалось загрузить библиотеку.","message":"Соединение задерживается или не удалось загрузить файл страницы. Повторите попытку.","retry":"Повторить","detail":"Подробности"},"uk":{"title":"Не вдалося завантажити бібліотеку.","message":"З’єднання затримується або не вдалося завантажити файл сторінки. Спробуйте ще раз.","retry":"Повторити","detail":"Деталі"},"id":{"title":"Pustaka tidak dapat dimuat.","message":"Koneksi tertunda atau berkas halaman tidak dapat dimuat. Silakan coba lagi.","retry":"Coba lagi","detail":"Detail"},"cs":{"title":"Knihovnu se nepodařilo načíst.","message":"Připojení se zpozdilo nebo se nepodařilo načíst soubor stránky. Zkuste to znovu.","retry":"Zkusit znovu","detail":"Podrobnosti"},"ms":{"title":"Perpustakaan tidak dapat dimuatkan.","message":"Sambungan tertangguh atau fail halaman tidak dapat dimuatkan. Sila cuba lagi.","retry":"Cuba lagi","detail":"Maklumat"}};
      return labels[entryLanguageId()] || labels.en;
    }
    function restoreSkeletons() {
      hidden.forEach(function (item) { if (item.node.isConnected) item.node.style.display = item.display; });
      hidden = [];
    }
    function bounded(promise,ms) {
      var timeout;return Promise.race([promise,new Promise(function(_,reject){timeout=setTimeout(function(){reject(new Error('Library recovery timed out'));},ms);})]).finally(function(){clearTimeout(timeout);});
    }
    function waitForController(build) {
      if(controllerBuild()===build)return Promise.resolve();
      return new Promise(function(resolve){var timer;
        function done(){clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',check);resolve();}
        function check(){if(controllerBuild()===build)done();}
        navigator.serviceWorker.addEventListener('controllerchange',check);timer=setTimeout(done,6000);check();
      });
    }
    async function retryEntry(manual) {
      if(!failed||finished||recovering||paused||navigator.onLine===false)return;
      recovering=true;var button=document.getElementById('library-entry-retry');if(button)button.disabled=true;
      var controller=new AbortController();recoveryController=controller;var timeout=setTimeout(function(){controller.abort();},RELEASE_AUTHORIZATION_TIMEOUT_MS);
      try {
        var epochKey='txt-reader.offline-epoch.v1', previous;
        try { previous=localStorage.getItem(epochKey); } catch (_) {}
        var response=await fetch('/api/system-update/authorization',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
        if(finished||paused)return;
        var finalUrl=new URL(response.url||location.href,location.href);
        if(response.status===401||(response.redirected&&finalUrl.pathname==='/login.html')){
          try {
            if(localStorage.getItem(epochKey)!==previous)return;
            localStorage.removeItem('txt-reader.offline-account.v1'+(previous?':'+previous:''));
            localStorage.setItem(epochKey,Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
          } catch(_) {}
          location.replace('/login.html');return;
        }
        if(!response.ok)throw new Error('Library recovery authorization HTTP '+response.status);
        var data=await response.json(),active=normalizeBuild(data.activeBuild)||PAGE_BUILD,url=new URL(location.href);
        if (!manual && url.searchParams.get('library_boot_retry') === active) {
          // An automatic retry can land on an iOS standalone window still
          // controlled by the previous worker. Retry the navigation one final
          // time rather than stranding the user behind the Retry button.
          if (!navigator.serviceWorker?.controller || secondaryRetryUsed(active) || url.searchParams.get('library_secondary_retry') === active) return;
          markSecondaryRetryUsed(active);
          url.searchParams.set('library_secondary_retry', active);
        }
        clearTimeout(timeout);
        // Catch up only to a release the server has already activated. Never
        // activate a pending server update from an entry-error recovery.
        if(navigator.serviceWorker&&controllerBuild()!==active){
          try {
          var registration=await bounded(navigator.serviceWorker.register('/sw-'+active+'.js',{scope:'/',updateViaCache:'none'}),ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS);
          await bounded(registration.update(),ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS).catch(function(){});
          var worker=registration.waiting||await waitForInstalledWorker(registration,6000);
          if(finished||paused)return;
          if(worker&&workerBuild(worker)===active)worker.postMessage({type:'TXT_READER_SKIP_WAITING',build:active,requestId:'library-entry-recovery',pass:PASS});
          await waitForController(active);
          } catch(workerError) {if(finished||paused)return;}
        }
        if(finished||paused)return;
        url.searchParams.set('v',active);url.searchParams.set('library_boot_retry',active);url.searchParams.set('entry_reload',String(Date.now()));
        location.replace(url.toString());
      } catch(error) {
        if(!finished&&!paused){var diagnostic=document.querySelector('#library-entry-recovery .library-entry-diagnostic');if(diagnostic)diagnostic.textContent=window.__TXT_READER_LIBRARY_ENTRY_ERROR__+' · '+String(error&&error.message||error);}
      } finally {clearTimeout(timeout);if(recoveryController===controller)recoveryController=null;recovering=false;if(button&&button.isConnected)button.disabled=false;}
    }
    // Safari home-screen web apps may resume with a controller which never
    // sends another controllerchange notification. Give this build one extra
    // automatic retry before requiring a manual tap. Keep it strictly bounded.
    var secondaryRetryKey = 'txt-reader.library-entry-secondary-retry-v1123';
    function secondaryRetryUsed(active) {
      try { return sessionStorage.getItem(secondaryRetryKey) === active; } catch (_) { return false; }
    }
    function markSecondaryRetryUsed(active) {
      try { sessionStorage.setItem(secondaryRetryKey, active); } catch (_) {}
    }
    function recoverWorker(){if(failed&&!finished)void retryEntry(false);}
    function show(error, pending) {
      if (finished || failed && pending || window.__TXT_READER_REBUILD_BOOT_OK__) return;
      failed = !pending; clearTimeout(timer);
      if (!pending) window.__TXT_READER_LIBRARY_ENTRY_ERROR__ = String(error && error.message || error || 'library entry failed').slice(0,500);
      if (!document.body) { document.addEventListener('DOMContentLoaded', function () { show(error, pending); }, {once:true}); return; }
      var existing = document.getElementById('library-entry-recovery');
      if (!pending && existing?.dataset.pending === 'true') existing.remove();
      if (!document.getElementById('library-entry-recovery')) {
        var words = language(), panel = document.createElement('section');
        panel.id = 'library-entry-recovery'; panel.setAttribute('role',pending?'status':'alert'); panel.tabIndex = -1;
        if (pending) panel.dataset.pending = 'true';
        var title = document.createElement('h2'); title.id = 'library-entry-title'; panel.setAttribute('aria-labelledby',title.id);
        title.textContent = pending ? translateEntryMessage('서재를 불러오는 중입니다.') : words.title;
        var text = document.createElement('p');
        text.textContent = pending ? translateEntryMessage('연결이 느립니다. 이 화면에서 계속 기다릴 수 있습니다.') : words.message;
        var retry = document.createElement('button'); retry.id = 'library-entry-retry'; retry.type = 'button'; retry.textContent = words.retry;
        retry.onclick = function () { if (pending) location.reload(); else void retryEntry(true); };
        var details = document.createElement('details'), summary = document.createElement('summary'), diagnostic = document.createElement('p');
        summary.textContent = words.detail; diagnostic.className='library-entry-diagnostic'; diagnostic.textContent = window.__TXT_READER_LIBRARY_ENTRY_ERROR__; details.append(summary,diagnostic);
        panel.append(title,text,retry); if (!pending) panel.append(details); document.body.append(panel);
        if (pending) return;
        document.querySelectorAll('#boot-skeleton,#novel-list .library-shelf-skeleton').forEach(function (node) { hidden.push({node:node,display:node.style.display}); node.style.display = 'none'; });
        document.documentElement.removeAttribute('aria-busy');
        if (!document.activeElement || document.activeElement === document.body) panel.focus({preventScroll:true});
      }
      recoverWorker();
    }
    function resourceError(event) {
      var src = String(event.target && event.target.src || event.filename || '');
      if (src.includes('/scripts/rebuild/')) show(event.error || new Error('Library module load failed: ' + src));
    }
    function arm() {
      paused=false;clearTimeout(timer);
      if (!finished && !window.__TXT_READER_REBUILD_BOOT_OK__) timer = setTimeout(function () { show(null,true); },75000);
    }
    window.__TXT_READER_LIBRARY_ENTRY_FAILED__ = show;
    window.__TXT_READER_LIBRARY_ENTRY_READY__ = function () {
      if (finished) return;
      finished = true; failed = false; clearTimeout(timer); recoveryController?.abort(); restoreSkeletons();
      window.__TXT_READER_LIBRARY_ENTRY_ERROR__ = '';
      document.getElementById('library-entry-recovery')?.remove();
      window.removeEventListener('error',resourceError,true);
      window.removeEventListener('pagehide',pause);
      window.removeEventListener('pageshow',arm);
      navigator.serviceWorker?.removeEventListener('controllerchange',recoverWorker);
      // Local/offline prefetch is important, but must not compete with initial
      // shelf hydration, fonts and API requests. Request it after the first
      // successful, visible library boot; never during the worker READY ACK.
      if (!navigator.serviceWorker) return;
      firstPreparation?.shelfReady();
      if (navigator.connection?.saveData) return;
      var preparationPaused = false;
      function preparationEligible() {
        return !preparationPaused && document.visibilityState !== 'hidden' && navigator.onLine !== false
          && !navigator.connection?.saveData && controllerBuild() === PAGE_BUILD;
      }
      var clearPreparationTimer = function () {
        window.clearTimeout(offlinePrecacheTimer);
        offlinePrecacheTimer = 0;
      };
      var deferOfflinePreparation = function () {
        if (!preparationEligible()) { clearPreparationTimer(); return; }
        if (offlinePrecacheTimer) return;
        offlinePrecacheTimer = window.setTimeout(function () {
          offlinePrecacheTimer = 0;
          if (!preparationEligible()) return;
          document.removeEventListener('visibilitychange', deferOfflinePreparation);
          window.removeEventListener('online', deferOfflinePreparation);
          window.removeEventListener('offline', clearPreparationTimer);
          window.removeEventListener('pagehide', pausePreparation);
          window.removeEventListener('pageshow', resumePreparation);
          navigator.serviceWorker.removeEventListener('controllerchange', deferOfflinePreparation);
          if(firstPreparation){ firstPreparation.start(); return; }
          try { navigator.serviceWorker.controller?.postMessage({
            type:'TXT_READER_CLIENT_BOOT_COMPLETE', build:PAGE_BUILD, revision:pageAssetRevision, pass:PASS
          }); } catch (_) {}
        }, 8000);
      };
      function pausePreparation() { preparationPaused = true; clearPreparationTimer(); }
      function resumePreparation() { preparationPaused = false; deferOfflinePreparation(); }
      document.addEventListener('visibilitychange', deferOfflinePreparation);
      window.addEventListener('online', deferOfflinePreparation);
      window.addEventListener('offline', clearPreparationTimer);
      window.addEventListener('pagehide', pausePreparation);
      window.addEventListener('pageshow', resumePreparation);
      navigator.serviceWorker.addEventListener('controllerchange', deferOfflinePreparation);
      deferOfflinePreparation();
    };
    function pause() { paused=true;clearTimeout(timer);clearTimeout(offlinePrecacheTimer);recoveryController?.abort(); }
    window.addEventListener('error',resourceError,true);
    window.addEventListener('pagehide',pause);
    window.addEventListener('pageshow',arm);
    navigator.serviceWorker?.addEventListener('controllerchange',recoverWorker);
    arm();
  }

  installLibraryEntryGuard();
  // A controlled page must wait for its worker to accept the build and asset
  // revision before requesting modules or preloading their dependencies.
  var entryLaunched = false;
  var entryReadyAccepted = false;
  var entryRevisionMismatch = false;
  var entryNeedsFreshDocument = false;
  var entryGateTimeout = 0;
  var entryGateRecoveryActive = false;
  var entryGateExpired = false;
  var libraryEntryStyleError = null;
  var entryName = IS_LIBRARY_PAGE ? 'library' : IS_METADATA_PAGE ? 'metadata' : 'reader';
  var ENTRY_WORKER_RECOVERY_KEY = 'txt-reader.' + entryName + '-worker-recovery-v1122';
  function reportEntryGateFailure(error) {
    if (IS_LIBRARY_PAGE) { window.__TXT_READER_LIBRARY_ENTRY_FAILED__?.(error); return; }
    var failureHandler = IS_METADATA_PAGE ? window.__TXT_READER_METADATA_ENTRY_FAILED__ : window.__TXT_READER_ENTRY_FAILED__;
    if (failureHandler) { failureHandler(error); return; }
    if (document.getElementById(entryName + '-entry-recovery')) return;
    var skeleton = document.getElementById('boot-skeleton');
    if (skeleton) skeleton.style.display = 'none';
    var panel = document.createElement('section'), title = document.createElement('h2');
    var message = document.createElement('p'), retry = document.createElement('button'), back = document.createElement('a');
    panel.id = entryName + '-entry-recovery'; panel.setAttribute('role','alert');
    title.textContent = translateEntryMessage(IS_METADATA_PAGE ? '메타데이터 화면을 불러오지 못했습니다.' : '본문을 열지 못했습니다');
    message.textContent = translateEntryMessage(String(error?.message || error));
    retry.type = 'button'; retry.textContent = translateEntryMessage('다시 시도');
    retry.onclick = function () { location.reload(); };
    back.href = '/library.html'; back.textContent = translateEntryMessage('서재로 돌아가기');
    panel.append(title,message,retry,back);
    if (IS_METADATA_PAGE) document.querySelector('.metadata-page-main')?.prepend(panel);
    else (document.body || document.documentElement).append(panel);
    document.documentElement.removeAttribute('aria-busy');
  }
  function startGatedEntryIfReady() {
    if (!IS_GATED_ENTRY_PAGE || entryLaunched) return;
    var deferred = document.querySelector && document.querySelector('script[data-' + entryName + '-entry-module]');
    if (!deferred || !document.body) return;
    var controller = navigator.serviceWorker && navigator.serviceWorker.controller;
    if (controller && (controllerBuild() !== PAGE_BUILD || !entryReadyAccepted)) return;
    if (libraryEntryStyleError) {
      if (reloadEntryRevision(pageAssetRevision)) return;
      entryLaunched = true;
      clearTimeout(entryGateTimeout);
      reportEntryGateFailure(libraryEntryStyleError);
      return;
    }
    if (IS_LIBRARY_PAGE && Array.from(document.querySelectorAll('link[data-library-entry-style]')).some(function(link){return !link.sheet;})) return;
    entryLaunched = true;
    clearTimeout(entryGateTimeout);
    if (IS_LIBRARY_PAGE) {
      window.removeEventListener('load', libraryEntryStylesheetSettled, true);
      window.removeEventListener('error', libraryEntryStylesheetSettled, true);
    }
    // A rejected speculative module preload can poison the document's module map.
    document.querySelectorAll('link[data-library-deferred-preload],link[data-entry-deferred-preload]').forEach(function (node) {
      node.rel = 'modulepreload';
    });
    function launchModule() {
      var script = document.createElement('script');
      script.type = 'module'; script.src = deferred.src;
      script.setAttribute('data-cfasync', 'false');
      script.setAttribute('data-' + entryName + '-entry-loaded', PAGE_BUILD);
      script.addEventListener('error', function () {
        if (IS_LIBRARY_PAGE) reportEntryGateFailure(new Error('Library module load failed: ' + script.src));
        else if (IS_METADATA_PAGE) reportEntryGateFailure(new Error('메타데이터 시작 파일을 불러오지 못했습니다.'));
        else if (!window.__TXT_READER_ENTRY_FAILED__) reportEntryGateFailure(new Error('리더 시작 파일을 불러오지 못했습니다.'));
      }, { once:true });
      deferred.parentNode.insertBefore(script, deferred.nextSibling);
    }
    var deferredGuard = document.querySelector('script[data-' + entryName + '-entry-guard]');
    if (!deferredGuard) { launchModule(); return; }
    var guard = document.createElement('script');
    guard.src = deferredGuard.src; guard.setAttribute('data-cfasync','false');
    guard.onload = guard.onerror = launchModule;
    deferredGuard.parentNode.insertBefore(guard,deferredGuard.nextSibling);
  }
  function scheduleGatedEntry() {
    if (!IS_GATED_ENTRY_PAGE) return;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startGatedEntryIfReady, {once:true});
    } else startGatedEntryIfReady();
  }
  function reloadEntryRevision(revision) {
    if (!revision || navigator.onLine === false) return false;
    var url = new URL(location.href);
    if (url.searchParams.get('entry_reload') === revision) return false;
    url.searchParams.set('entry_reload', revision);
    clearTimeout(entryGateTimeout);
    entryLaunched = true;
    location.replace(url.href);
    return true;
  }
  function acceptEntryController(event) {
    if (!IS_GATED_ENTRY_PAGE || event.source !== navigator.serviceWorker.controller
        || normalizeBuild(event.data.build) !== PAGE_BUILD || controllerBuild() !== PAGE_BUILD) return;
    var retainedReader = IS_SERVER_READER_PAGE && pageAssetRevision && normalizeRevision(event.data.offlineReaderRevision) === pageAssetRevision;
    if (pageAssetRevision && normalizeRevision(event.data.revision) !== pageAssetRevision && !retainedReader) {
      if (entryLaunched) return;
      entryRevisionMismatch = true;
      entryNeedsFreshDocument = true;
      void recoverEntryWorker();
      return;
    }
    entryRevisionMismatch = false;
    if (entryNeedsFreshDocument && reloadEntryRevision(pageAssetRevision)) return;
    entryReadyAccepted = true;
    scheduleGatedEntry();
  }
  // Never fail the shelf merely because installing an updated worker took 12s.
  // The old build can keep controlling an already-open tab even after the server
  // starts returning newer HTML; an ESM request at this point would be blocked.
  function boundedEntryTask(promise, ms) {
    var timeout;
    return Promise.race([promise, new Promise(function (_, reject) {
      timeout = setTimeout(function () { reject(new Error('Worker activation timed out')); }, ms);
    })]).finally(function () { clearTimeout(timeout); });
  }
  function entryWorkerRecoveryUsed() {
    try { return sessionStorage.getItem(ENTRY_WORKER_RECOVERY_KEY) === PAGE_BUILD; } catch (_) { return false; }
  }
  function markEntryWorkerRecoveryUsed() {
    try { sessionStorage.setItem(ENTRY_WORKER_RECOVERY_KEY, PAGE_BUILD); } catch (_) {}
  }
  function waitForEntryController(ms, previous) {
    return new Promise(function (resolve) {
      var ready = function () { return controllerBuild() === PAGE_BUILD && navigator.serviceWorker.controller !== previous; };
      if (ready()) return resolve(true);
      var timer = 0;
      function finish() {
        clearTimeout(timer);
        navigator.serviceWorker.removeEventListener('controllerchange', check);
        resolve(ready());
      }
      function check() { if (ready()) finish(); }
      navigator.serviceWorker.addEventListener('controllerchange', check);
      timer = setTimeout(finish, ms);
      check();
    });
  }
  async function recoverEntryWorker() {
    if (entryLaunched || entryGateRecoveryActive) return;
    // Do not install, replace or unregister a worker in a suspended background tab.
    if (document.visibilityState === 'hidden') { entryGateExpired = true; return; }
    entryGateExpired = false;
    if (!navigator.serviceWorker || navigator.onLine === false) {
      reportEntryGateFailure(new Error(IS_LIBRARY_PAGE ? 'Library worker is unavailable or offline' : IS_METADATA_PAGE ? '서버 연결을 확인해 주세요.' : '리더의 오프라인 파일을 확인하지 못했습니다.'));
      return;
    }
    entryGateRecoveryActive = true;
    try {
      if (controllerBuild() === PAGE_BUILD && !entryRevisionMismatch) {
        // Message delivery may have raced with a controllerchange. Retry the
        // explicit READY protocol before attempting a registration repair.
        announceClientBuild();
        await new Promise(function (resolve) { setTimeout(resolve, 1500); });
        if (entryLaunched || entryReadyAccepted) return;
      }
      var authorization = await authorizeSystemUpdate(true);
      if (entryLaunched || entryReadyAccepted) return;
      if (authorization.transient || authorization.activeBuild !== PAGE_BUILD) {
        throw new Error('Entry release not verified: active=' + (authorization.activeBuild || 'unknown'));
      }
      if (pageAssetRevision && authorization.activeAssetRevision && authorization.activeAssetRevision !== pageAssetRevision) {
        if (reloadEntryRevision(authorization.activeAssetRevision)) return;
        throw new Error('Entry asset revision does not match the active release');
      }
      var reg = await boundedEntryTask(navigator.serviceWorker.register('/sw-' + PAGE_BUILD + '.js', {
        scope:'/', updateViaCache:'none'
      }), ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS);
      if (entryLaunched || entryReadyAccepted) return;
      if (controllerBuild() !== PAGE_BUILD || entryRevisionMismatch) {
        var previous = navigator.serviceWorker.controller;
        var worker = reg.waiting || await waitForInstalledWorker(reg, ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS);
        if (entryLaunched || entryReadyAccepted) return;
        if (worker && workerBuild(worker) === PAGE_BUILD) {
          worker.postMessage({type:'TXT_READER_SKIP_WAITING', pass:PASS, build:PAGE_BUILD, requestId:entryName+'-bootstrap-repair'});
        }
        await waitForEntryController(7500, previous);
      }
      if (entryLaunched || entryReadyAccepted) return;
      if (controllerBuild() === PAGE_BUILD) {
        announceClientBuild();
        await new Promise(function (resolve) { setTimeout(resolve, 1500); });
        if (entryLaunched || entryReadyAccepted) return;
      }
      // Last resort for a stale, non-activating controller: unregister only the
      // root-scope worker and reload ONCE. CacheStorage and IndexedDB remain
      // intact. Do not run this while offline or without a verified release.
      if (!entryWorkerRecoveryUsed() && navigator.onLine !== false) {
        markEntryWorkerRecoveryUsed();
        var current = await boundedEntryTask(navigator.serviceWorker.getRegistration('/'), 4000).catch(function () { return reg; });
        if (current && current.unregister) await boundedEntryTask(current.unregister(), 4500);
        var url = new URL(location.href);
        url.searchParams.set(entryName+'_worker_recovery', PAGE_BUILD);
        location.replace(url.toString());
        return;
      }
      throw new Error('Worker did not accept entry build ' + PAGE_BUILD);
    } catch (error) {
      if (!entryLaunched) reportEntryGateFailure(error);
    } finally { entryGateRecoveryActive = false; }
  }
  function libraryEntryStylesheetSettled(event) {
    if (entryLaunched || !event.target?.matches?.('link[data-library-entry-style]')) return;
    if (event.type === 'error') {
      libraryEntryStyleError = new Error('Library stylesheet load failed: ' + event.target.href);
      entryNeedsFreshDocument = true;
    }
    if (document.readyState !== 'loading') startGatedEntryIfReady();
  }
  if (IS_LIBRARY_PAGE) {
    window.addEventListener('load', libraryEntryStylesheetSettled, true);
    window.addEventListener('error', libraryEntryStylesheetSettled, true);
  }
  if (IS_GATED_ENTRY_PAGE) {
    scheduleGatedEntry();
    entryGateTimeout = setTimeout(function () {
      if (!entryLaunched) { entryGateExpired = true; void recoverEntryWorker(); }
    }, 6000);
    function resumeEntryGate() {
      if (entryLaunched || document.visibilityState === 'hidden') return;
      announceClientBuild(); scheduleGatedEntry();
      if (entryGateExpired) void recoverEntryWorker();
    }
    window.addEventListener('pageshow', resumeEntryGate);
    document.addEventListener('visibilitychange', resumeEntryGate);
  }
  if (!('serviceWorker' in navigator)) { scheduleGatedEntry(); return; }

  var registrationRef = null;
  var registrationPromise = null;
  var pendingWorker = null;
  var activationAttempt = null;
  var applyButtonRef = null;
  var banner = null;
  var bannerMessageRef = null;
  var reloadScheduled = false;
  var reloadRequired = false;
  var authorizationPromise = null;
  var authorizationCache = null;
  var authorizationAt = 0;
  var applyAuthorizationInFlight = false;
  var UPDATE_INTENT_KEY = 'txt-reader.system-update-intent';
  var UPDATE_INTENT_TTL_MS = 2 * 60 * 1000;
  var UPDATE_SNOOZE_PREFIX = 'txt-reader.system-update-snooze:';
  var UPDATE_SESSION_SNOOZE_PASS = 'v735-update-session-snooze-pass';
  var RELOAD_GUARD_KEY = 'txt-reader.system-update-reload-guard';
  var reloadAttemptsMemory = {};
  function activeBuildIsNewer(active) {
    var current = Number(String(PAGE_BUILD).replace('rebuild-v', ''));
    var next = Number(String(active || '').replace('rebuild-v', ''));
    return normalizeBuild(active) && next > current;
  }

  function pendingReleaseNeedsActivation(authorization) {
    var pending = authorization && authorization.pendingBuild;
    return !!(pending && pending !== authorization.activeBuild && (pending === PAGE_BUILD || activeBuildIsNewer(pending)));
  }

  function updateSnoozeKey(build) {
    var normalized = normalizeBuild(build || TARGET_BUILD);
    return normalized ? UPDATE_SNOOZE_PREFIX + normalized : '';
  }

  function isUpdateSnoozed(build) {
    var key = updateSnoozeKey(build);
    if (!key) return false;
    try { return sessionStorage.getItem(key) === '1'; } catch (_) { return false; }
  }

  function snoozeUpdate(build) {
    var key = updateSnoozeKey(build);
    if (!key) return;
    try { sessionStorage.setItem(key, '1'); } catch (_) {}
    document.documentElement.dataset.systemUpdateSnoozedBuild = normalizeBuild(build || TARGET_BUILD);
    document.documentElement.dataset.systemUpdateSnoozePass = UPDATE_SESSION_SNOOZE_PASS;
  }

  function clearUpdateSnooze(build) {
    var key = updateSnoozeKey(build);
    if (!key) return;
    try { sessionStorage.removeItem(key); } catch (_) {}
    if (document.documentElement.dataset.systemUpdateSnoozedBuild === normalizeBuild(build || TARGET_BUILD)) delete document.documentElement.dataset.systemUpdateSnoozedBuild;
  }

  function writeUpdateIntent() {
    try {
      sessionStorage.setItem(UPDATE_INTENT_KEY, JSON.stringify({ build:TARGET_BUILD, approvedAt:Date.now() }));
    } catch (_) {}
  }

  function hasUpdateIntent() {
    try {
      var raw = sessionStorage.getItem(UPDATE_INTENT_KEY);
      if (!raw) return false;
      var value = JSON.parse(raw);
      var approvedAt = Number(value && value.approvedAt || 0);
      var valid = String(value && value.build || '') === TARGET_BUILD && approvedAt > 0 && Date.now() - approvedAt <= UPDATE_INTENT_TTL_MS;
      if (!valid) sessionStorage.removeItem(UPDATE_INTENT_KEY);
      return valid;
    } catch (_) { return false; }
  }

  function clearUpdateIntent() {
    try { sessionStorage.removeItem(UPDATE_INTENT_KEY); } catch (_) {}
  }

  // Prune an approval token left by the previous build after the automatic reload.
  hasUpdateIntent();
  try {
    var previousReload = JSON.parse(sessionStorage.getItem(RELOAD_GUARD_KEY) || '{}');
    if (previousReload.build === PAGE_BUILD) sessionStorage.removeItem(RELOAD_GUARD_KEY);
  } catch (_) {}

  function parseAuthorization(response) {
    return response.text().then(function (text) {
      var data = {};
      try { data = text ? JSON.parse(text) : {}; } catch (_) {}
      return { ok:response.ok, status:response.status, data:data || {} };
    });
  }

  function authorizeSystemUpdate(force) {
    if(IS_LOCAL_APP_PAGE)return Promise.resolve({allowed:false,transient:false,reason:'local_only',activeBuild:PAGE_BUILD,pendingBuild:'',packageBuild:PACKAGE_BUILD,updateAvailable:false});
    if (!force && authorizationCache && Date.now() - authorizationAt < 30000) return Promise.resolve(authorizationCache);
    if (authorizationPromise) return authorizationPromise;
    var controller = new AbortController();
    var timeout = window.setTimeout(function () { controller.abort(); }, RELEASE_AUTHORIZATION_TIMEOUT_MS);
    authorizationPromise = fetch('/api/system-update/authorization', { method:'GET', credentials:'same-origin', cache:'no-store', signal:controller.signal })
      .then(parseAuthorization)
      .then(function (result) {
        if (result.status === 429 || result.status >= 500) throw new Error('update authorization unavailable');
        authorizationCache = {
          allowed:!!(result.ok && result.data && result.data.allowed === true),
          transient:false,
          reason:String(result.data && result.data.reason || (result.status === 401 ? 'login_required' : 'permission_required')),
          subAdminAllowed:!!(result.data && result.data.subAdminAllowed),
          libraryAccessAllowed:!!(result.data && result.data.libraryAccessAllowed),
          metadataAccessAllowed:!!(result.data && result.data.metadataAccessAllowed),
          activeBuild:normalizeBuild(result.data && result.data.activeBuild),
          activeAssetRevision:normalizeRevision(result.data && result.data.activeAssetRevision),
          pendingBuild:normalizeBuild(result.data && result.data.pendingBuild),
          packageBuild:normalizeBuild(result.data && result.data.packageBuild),
          updateAvailable:!!(result.data && result.data.updateAvailable)
        };
        var nextTarget = authorizationCache.allowed && authorizationCache.pendingBuild ? authorizationCache.pendingBuild : (authorizationCache.activeBuild || PAGE_BUILD);
        if (nextTarget) { TARGET_BUILD = nextTarget; WORKER_URL = '/sw-' + TARGET_BUILD + '.js'; }
        document.documentElement.dataset.systemUpdateActiveBuild = authorizationCache.activeBuild || '';
        document.documentElement.dataset.systemUpdatePendingBuild = authorizationCache.pendingBuild || '';
        authorizationAt = Date.now();
        document.documentElement.dataset.systemUpdateAllowed = authorizationCache.allowed ? '1' : '0';
        return authorizationCache;
      })
      .catch(function () {
        authorizationCache = { allowed:false, transient:true, reason:'authorization_unavailable', subAdminAllowed:false, libraryAccessAllowed:false, metadataAccessAllowed:false, activeBuild:PAGE_BUILD, pendingBuild:'', packageBuild:PACKAGE_BUILD, updateAvailable:false };
        authorizationAt = Date.now();
        document.documentElement.dataset.systemUpdateAllowed = 'unknown';
        return authorizationCache;
      })
      .finally(function () { window.clearTimeout(timeout); authorizationPromise = null; });
    return authorizationPromise;
  }

  function dispatchUpdateRequired(detail) {
    document.documentElement.dataset.serviceWorkerUpdate = 'ready';
    try {
      document.dispatchEvent(new CustomEvent('txt-reader:service-worker-updated', {
        detail: Object.assign({ pass:PASS, build:TARGET_BUILD, pageBuild:PAGE_BUILD, at:Date.now() }, detail || {})
      }));
    } catch {}
  }

  function removeBanner() {
    if (applyButtonRef) applyButtonRef.onclick = null;
    if (banner) banner.remove();
    banner = null;
    bannerMessageRef = null;
    applyButtonRef = null;
  }

  function clearResolvedUpdateNotice(reannounce = true) {
    // A verified release check found that this page is already current.
    // Worker messages or a banner left before the tab slept are no longer actionable.
    var resumeHandshake = reannounce || reloadRequired || !!document.documentElement.dataset.systemUpdateReloadStopped;
    reloadRequired = false;
    TARGET_BUILD = PAGE_BUILD;
    WORKER_URL = '/sw-' + PAGE_BUILD + '.js';
    delete document.documentElement.dataset.serviceWorkerUpdate;
    delete document.documentElement.dataset.systemUpdateReloadStopped;
    removeBanner();
    if (resumeHandshake) announceClientBuild();
  }

  function clearAttempt() {
    if (activationAttempt && activationAttempt.timer) window.clearTimeout(activationAttempt.timer);
    activationAttempt = null;
    applyAuthorizationInFlight = false;
  }

  function setButtonReady(label) {
    if (!applyButtonRef || !applyButtonRef.isConnected) return;
    applyButtonRef.disabled = false;
    applyButtonRef.textContent = label || '업데이트 적용';
  }

  function setButtonBusy(label) {
    if (!applyButtonRef || !applyButtonRef.isConnected) return;
    applyButtonRef.disabled = true;
    applyButtonRef.textContent = label || '적용 중…';
  }

  function retryReloadManually() {
    var target = normalizeBuild(TARGET_BUILD) || PAGE_BUILD;
    reloadAttemptsMemory[target] = 0;
    try { sessionStorage.removeItem(RELOAD_GUARD_KEY); } catch (_) {}
    if (typeof location.replace === 'function' && location.href) {
      var url = new URL(location.href);
      url.searchParams.set('reader_build_refresh', target);
      url.searchParams.set('reader_build_attempt', '1');
      try { sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({build:target,count:1})); } catch (_) {}
      reloadScheduled = true;
      location.replace(url.toString());
    } else location.reload();
  }

  function scheduleReload() {
    if (reloadScheduled) return;
    var target = normalizeBuild(TARGET_BUILD) || PAGE_BUILD;
    var count = reloadAttemptsMemory[target] || 0;
    try {
      var previous = JSON.parse(sessionStorage.getItem(RELOAD_GUARD_KEY) || '{}');
      if (previous.build === target) count = Math.max(count, Number(previous.count) || 0);
    } catch (_) {}
    try {
      var priorUrl = new URL(location.href);
      if (priorUrl.searchParams.get('reader_build_refresh') === target)
        count = Math.max(count, Number(priorUrl.searchParams.get('reader_build_attempt')) || 0);
    } catch (_) {}
    if (count >= 2) {
      document.documentElement.dataset.systemUpdateReloadStopped = target;
      announceClientBuild('TXT_READER_RELOAD_DEFERRED');
      if (bannerMessageRef) {
        bannerMessageRef.textContent = '새 버전 전환을 두 번 시도했지만 오래된 화면이 계속 제공되어 자동 새로고침을 중단했습니다. 관리자에게 알려주세요.';
        setButtonReady('수동 재시도');
        applyButtonRef.onclick = retryReloadManually;
      } else if (!SILENT_UPDATE_UI) createBanner('새 버전 전환이 반복되어 자동 새로고침을 중단했습니다. 관리자에게 알려주세요.', '수동 재시도', retryReloadManually, false);
      return;
    }
    count += 1;
    reloadAttemptsMemory[target] = count;
    try { sessionStorage.setItem(RELOAD_GUARD_KEY, JSON.stringify({build:target,count:count})); } catch (_) {}
    reloadScheduled = true;
    clearAttempt();
    if (typeof location.replace === 'function' && location.href) {
      var url = new URL(location.href);
      url.searchParams.set('reader_build_refresh', target);
      url.searchParams.set('reader_build_attempt', String(count));
      location.replace(url.toString());
    } else location.reload();
  }

  function createBanner(message, primaryLabel, primaryHandler, allowDismiss) {
    if (SILENT_UPDATE_UI) return null;
    if (banner && banner.isConnected) {
      if (activationAttempt || applyAuthorizationInFlight || reloadScheduled) return banner;
      if (bannerMessageRef) bannerMessageRef.textContent = message;
      if (applyButtonRef) {
        applyButtonRef.disabled = false;
        applyButtonRef.textContent = primaryLabel;
        applyButtonRef.onclick = primaryHandler;
      }
      return banner;
    }
    banner = document.createElement('div');
    banner.id = 'txt-reader-update-banner';
    banner.className = 'txt-reader-update-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    var copy = document.createElement('span');
    copy.textContent = message;
    bannerMessageRef = copy;
    var primary = document.createElement('button');
    primary.type = 'button';
    primary.textContent = primaryLabel;
    applyButtonRef = primary;
    // Use one DOM event path only. Rebinding updates this property instead of
    // stacking listeners when the same banner is reused.
    primary.onclick = function (event) {
      if (primary.disabled) return;
      return primaryHandler(event);
    };
    banner.append(copy, primary);
    if (allowDismiss !== false) {
      var dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'secondary';
      dismiss.textContent = '나중에';
      dismiss.addEventListener('click', function () { snoozeUpdate(TARGET_BUILD); removeBanner(); });
      banner.append(dismiss);
    }
    (document.body || document.documentElement).append(banner);
    return banner;
  }

  function announceClientBuild(messageType) {
    var controller = navigator.serviceWorker.controller;
    if (!controller || typeof controller.postMessage !== 'function') return false;
    try {
      controller.postMessage({ type:messageType || 'TXT_READER_CLIENT_BUILD_READY', build:PAGE_BUILD, pass:PASS, at:Date.now() });
      return true;
    } catch (_) { return false; }
  }

  function controllerBuild() {
    try {
      var controller = navigator.serviceWorker.controller;
      var pathname = new URL(String(controller && controller.scriptURL || ''), location.href).pathname;
      var match = pathname.match(/^\/sw-(rebuild-v\d+)\.js$/);
      return match ? normalizeBuild(match[1]) : '';
    } catch (_) { return ''; }
  }

  function workerBuild(worker) {
    try {
      var pathname = new URL(String(worker && worker.scriptURL || ''), location.href).pathname;
      var match = pathname.match(/^\/sw-(rebuild-v\d+)\.js$/);
      return match ? normalizeBuild(match[1]) : '';
    } catch (_) { return ''; }
  }

  var passiveCatchUpWorker = null;
  function catchUpActiveWorker(registration, authorization, worker) {
    var oldBuild = controllerBuild();
    if (!worker || worker.state !== 'installed' || workerBuild(worker) !== PAGE_BUILD || !authorization || authorization.transient
      || authorization.activeBuild !== PAGE_BUILD
      || !oldBuild || worker === navigator.serviceWorker.controller) return false;
    if (worker === passiveCatchUpWorker) return true;
    if (oldBuild === PAGE_BUILD) {
      // Let open tabs finish using their current worker. The installed
      // replacement can verify and store its own revision independently.
      if (firstPreparation && pageAssetRevision) {
        try { worker.postMessage({type:'TXT_READER_LOCAL_PREPARATION_REVISION'}); } catch (_) { return false; }
        passiveCatchUpWorker = worker;
      }
      return true;
    }
    // The server has already activated this newer build.
    try {
      worker.postMessage({ type:'TXT_READER_SKIP_WAITING', pass:PASS, build:PAGE_BUILD, requestId:'passive-catch-up' });
    } catch (_) { return false; }
    passiveCatchUpWorker = worker;
    return true;
  }

  function showReloadRequiredNotice(detail) {
    var active = normalizeBuild(detail && detail.activeBuild) || TARGET_BUILD;
    if (active && active !== PAGE_BUILD && !activeBuildIsNewer(active)) return;
    if (hasUpdateIntent() || activationAttempt) {
      TARGET_BUILD = active;
      return scheduleReload();
    }
    if (active === PAGE_BUILD) { checkActiveRelease(); return; }
    reloadRequired = true;
    TARGET_BUILD = active;
    document.documentElement.dataset.serviceWorkerUpdate = 'reload-required';
    announceClientBuild('TXT_READER_RELOAD_DEFERRED');
    dispatchUpdateRequired(Object.assign({ source:'active-worker-reload-required' }, detail || {}));
    if (isUpdateSnoozed(TARGET_BUILD)) return;
    createBanner(
      '새 버전이 활성화되었습니다. 현재 읽기 위치를 저장한 뒤 새 버전으로 전환하십시오.',
      '새 버전으로 전환',
      function () { scheduleReload(); },
      true
    );
  }

  function beginAttempt() {
    if (activationAttempt) return activationAttempt;
    activationAttempt = { id:'upd_'+Date.now()+'_'+Math.random().toString(16).slice(2), startedAt:Date.now(), timer:0, skipWaitingWorker:null, skipWaitingSent:false, releaseActivated:false, releaseActivationPromise:null };
    return activationAttempt;
  }

  function parseJsonResponse(response) {
    return response.text().then(function (text) {
      var data = {};
      try { data = text ? JSON.parse(text) : {}; } catch (_) {}
      return { ok:response.ok, status:response.status, data:data || {} };
    });
  }

  function activatePendingRelease(attempt) {
    if (attempt.releaseActivated) return Promise.resolve({ ok:true, activeBuild:TARGET_BUILD, alreadyActive:true });
    if (attempt.releaseActivationPromise) return attempt.releaseActivationPromise;
    attempt.releaseActivationPromise = authorizeSystemUpdate(true).then(function (fresh) {
      if (!fresh.pendingBuild && fresh.activeBuild === TARGET_BUILD) {
        attempt.releaseActivated = true;
        return { ok:true, activeBuild:TARGET_BUILD, alreadyActive:true };
      }
      if (!fresh.allowed) throw new Error(fresh.reason || 'system_update_permission_required');
      if (fresh.pendingBuild) { TARGET_BUILD = fresh.pendingBuild; WORKER_URL = '/sw-' + TARGET_BUILD + '.js'; }
      return fetch('/api/csrf', { method:'GET', credentials:'same-origin', cache:'no-store' })
        .then(parseJsonResponse)
        .then(function (csrfResult) {
          var token = String(csrfResult.data && csrfResult.data.csrfToken || '');
          if (!csrfResult.ok || !token) throw new Error('csrf_unavailable');
          return fetch('/api/system-update/activate', {
            method:'POST',
            credentials:'same-origin',
            cache:'no-store',
            headers:{ 'Content-Type':'application/json', 'X-CSRF-Token':token },
            body:JSON.stringify({ build:TARGET_BUILD })
          });
        })
        .then(parseJsonResponse)
        .then(function (result) {
          if (!result.ok || !result.data || result.data.ok !== true) {
            var error = new Error(String(result.data && (result.data.message || result.data.error) || 'release_activation_failed'));
            error.status = result.status;
            throw error;
          }
          attempt.releaseActivated = true;
          TARGET_BUILD = normalizeBuild(result.data.activeBuild) || TARGET_BUILD;
          WORKER_URL = '/sw-' + TARGET_BUILD + '.js';
          return result.data;
        });
    }).finally(function () { attempt.releaseActivationPromise = null; });
    return attempt.releaseActivationPromise;
  }

  function sendSkipWaiting(worker, attempt) {
    setButtonBusy('새 버전으로 전환 중…');
    if (!attempt.skipWaitingSent || attempt.skipWaitingWorker !== worker) {
      attempt.skipWaitingWorker = worker;
      attempt.skipWaitingSent = true;
      writeUpdateIntent();
      worker.postMessage({ type:'TXT_READER_SKIP_WAITING', pass:PASS, build:TARGET_BUILD, requestId:attempt.id });
    }
    if (!attempt.timer) {
      attempt.timer = window.setTimeout(function () {
        if (!activationAttempt || activationAttempt.id !== attempt.id || reloadScheduled) return;
        authorizeSystemUpdate(true).then(function (fresh) {
          if (!activationAttempt || activationAttempt.id !== attempt.id || reloadScheduled) return;
          if (fresh.activeBuild === TARGET_BUILD && attempt.releaseActivated) return scheduleReload();
          if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 활성화가 지연되고 있습니다. 상태를 다시 확인하십시오.';
          clearAttempt(); setButtonReady('상태 다시 확인');
        });
      }, 15000);
    }
    return true;
  }

  function postSkipWaiting(worker) {
    if (!worker || typeof worker.postMessage !== 'function' || worker.state === 'redundant') {
      if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '설치된 업데이트 worker를 사용할 수 없습니다. 다시 확인하십시오.';
      setButtonReady('다시 확인');
      return false;
    }
    pendingWorker = worker;
    var attempt = beginAttempt();
    setButtonBusy('업데이트 검증 및 활성화 중…');
    activatePendingRelease(attempt).then(function () {
      if (!activationAttempt || activationAttempt.id !== attempt.id || reloadScheduled) return;
      sendSkipWaiting(worker, attempt);
    }).catch(function (error) {
      if (!activationAttempt || activationAttempt.id !== attempt.id || reloadScheduled) return;
      clearUpdateIntent();
      clearAttempt();
      if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '새 버전 활성화에 실패했습니다. 기존 버전은 유지됩니다. 다시 시도하십시오.';
      setButtonReady('다시 시도');
      try { console.error('[system-update] activation failed', error); } catch (_) {}
    });
    return true;
  }

  function installedWorker(registration) {
    var worker = registration && registration.waiting;
    if (worker && worker.state !== 'redundant') return worker;
    worker = pendingWorker || registration && registration.installing;
    return worker && worker.state === 'installed' ? worker : null;
  }

  function waitForInstalledWorker(registration, timeoutMs) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = 0;
      var observed = new Set();
      function finish(worker) {
        if (settled) return;
        settled = true;
        if (timer) window.clearTimeout(timer);
        resolve(worker || null);
      }
      function observe(worker) {
        if (!worker || observed.has(worker)) return;
        observed.add(worker);
        pendingWorker = worker;
        if (worker.state === 'installed') return finish(worker);
        if (worker.state === 'redundant') return;
        worker.addEventListener('statechange', function () {
          if (worker.state === 'installed') finish(worker);
          else if (worker.state === 'redundant' && observed.size === 1) finish(null);
        });
      }
      var ready = installedWorker(registration);
      if (ready) return finish(ready);
      observe(registration && registration.installing);
      if (registration && typeof registration.addEventListener === 'function') {
        registration.addEventListener('updatefound', function () { observe(registration.installing); }, { once:true });
      }
      timer = window.setTimeout(function () { finish(installedWorker(registration)); }, Math.max(1000, Number(timeoutMs) || 12000));
      Promise.resolve(registration && typeof registration.update === 'function' ? registration.update() : null)
        .then(function () {
          var after = installedWorker(registration);
          if (after) finish(after);
          else observe(registration && registration.installing);
        })
        .catch(function () { finish(installedWorker(registration)); });
    });
  }

  // The registration script is served from the new package, but a page loaded
  // from the active (older) release still carries its old ?v= build. Registering
  // that old URL alone cannot install a newer *pending* worker. Keep the fast
  // initial registration and explicitly retarget after authorization resolves.
  function ensureTargetWorkerRegistration(registration) {
    var target = normalizeBuild(TARGET_BUILD);
    if (!target || !registration) return Promise.resolve(registration);
    var workers = [registration.waiting, registration.installing, registration.active];
    if (workers.some(function(worker) { return worker && worker.state !== 'redundant' && workerBuild(worker) === target; })) {
      return Promise.resolve(registration);
    }
    return navigator.serviceWorker.register('/sw-' + target + '.js', { scope:'/', updateViaCache:'none' });
  }

  function requestWorkerActivation() {
    function useRegistration(registration) {
      registrationRef = registration || registrationRef;
      if (!registrationRef) {
        if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 등록 정보를 찾을 수 없습니다.';
        return setButtonReady('다시 확인');
      }
      var ready = installedWorker(registrationRef);
      if (ready && workerBuild(ready) === TARGET_BUILD) return postSkipWaiting(ready);
      setButtonBusy('새 버전 설치 확인 중…');
      // A pre-existing registration may still point to the old page build.
      // Recheck server state before installing the pending build's own URL.
      authorizeSystemUpdate(true).then(function (fresh) {
        if (!activationAttempt || reloadScheduled) return null;
        if (activeBuildIsNewer(fresh.activeBuild)) {
          clearAttempt(); showReloadRequiredNotice({source:'update-already-active',activeBuild:fresh.activeBuild});
          return null;
        }
        if (!fresh.allowed || !pendingReleaseNeedsActivation(fresh)) {
          clearAttempt();
          if (fresh.transient) {
            if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 상태 조회에 실패했습니다. 네트워크 상태를 확인하십시오.';
            setButtonReady('다시 확인');
          } else clearResolvedUpdateNotice();
          return null;
        }
        return ensureTargetWorkerRegistration(registrationRef);
      }).then(function (registration) {
        if (!registration || !activationAttempt || reloadScheduled) return;
        registrationRef = registration;
        var worker = installedWorker(registration);
        if (worker && workerBuild(worker) === TARGET_BUILD) return postSkipWaiting(worker);
        return waitForInstalledWorker(registration, 12000).then(function (installed) {
          if (!activationAttempt || reloadScheduled) return;
          if (installed && workerBuild(installed) === TARGET_BUILD) return postSkipWaiting(installed);
          if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '새 버전 서비스 워커의 설치가 완료되지 않았습니다. 네트워크 및 서비스 워커 상태를 확인하십시오.';
          clearAttempt(); setButtonReady('다시 확인');
        });
      }).catch(function (error) {
        if (!activationAttempt || reloadScheduled) return;
        if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '새 버전 서비스 워커 등록에 실패했습니다. 연결 상태를 확인하십시오.';
        clearAttempt(); setButtonReady('다시 확인');
        try { console.error('[system-update] pending worker installation failed', error); } catch (_) {}
      });
    }
    if (registrationRef) return useRegistration(registrationRef);
    startRegistration().then(useRegistration).catch(function () {
      if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 확인에 실패했습니다. 네트워크 상태를 확인하십시오.';
      setButtonReady('다시 확인');
    });
  }

  function applyUpdate() {
    if (activationAttempt) {
      requestWorkerActivation();
      return;
    }
    if (applyAuthorizationInFlight) return;
    applyAuthorizationInFlight = true;
    setButtonBusy('권한 확인 중…');
    authorizeSystemUpdate(true).then(function (fresh) {
      applyAuthorizationInFlight = false;
      clearUpdateSnooze(fresh.pendingBuild || TARGET_BUILD);
      if (!fresh.allowed) {
        clearAttempt();
        if (fresh.transient || fresh.reason === 'authorization_unavailable') {
          if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 권한 확인에 실패했습니다. 네트워크 상태를 확인한 뒤 다시 시도하십시오.';
          setButtonReady('권한 다시 확인');
          return;
        }
        removeBanner();
        return;
      }
      beginAttempt();
      setButtonBusy('적용 및 전환 중…');
      requestWorkerActivation();
    }).catch(function () {
      applyAuthorizationInFlight = false;
      clearAttempt();
      if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 권한 확인에 실패했습니다. 네트워크 상태를 확인한 뒤 다시 시도하십시오.';
      setButtonReady('권한 다시 확인');
    });
  }

  function startRegistration() {
    if (registrationPromise) return registrationPromise;
    // Registration is safe before release authorization: a waiting worker
    // still verifies activation against the server. Parallelizing these two
    // network requests removes an unnecessary cold-start dependency chain.
    var registrationTask = navigator.serviceWorker.register(WORKER_URL, {
      scope: '/', updateViaCache:'none'
    });
    registrationPromise = Promise.all([authorizeSystemUpdate(false), registrationTask]).then(function (results) {
      var authorization = results[0], registration = results[1];
      // A pending build is different from the page's current build after a
      // package update. Install the pending worker even if the initial register
      // has already succeeded against the previous page's worker URL.
      if (authorization && authorization.allowed && pendingReleaseNeedsActivation(authorization)) {
        return ensureTargetWorkerRegistration(registration).then(function (targetRegistration) {
          return { authorization:authorization, registration:targetRegistration };
        });
      }
      return { authorization:authorization, registration:registration };
    }).then(function (result) {
      var registration = result.registration;
      var authorization = result.authorization;
      registrationRef = registration;
      document.documentElement.dataset.serviceWorkerPass = PASS;
      announceClientBuild();
      if (registration.waiting) {
        pendingWorker = registration.waiting;
        if (activationAttempt) postSkipWaiting(registration.waiting);
        else if (!catchUpActiveWorker(registration, authorization, registration.waiting) && TARGET_BUILD !== PAGE_BUILD) {
          showUpdateNotice({ source:'waiting-worker', worker:registration.waiting, targetBuild:TARGET_BUILD });
        }
      }
      var observedWorker;
      function observeInstallingWorker() {
        var worker = registration.installing;
        if (!worker || worker === observedWorker) return;
        observedWorker = worker;
        pendingWorker = worker;
        worker.addEventListener('statechange', function () {
          if (worker.state !== 'installed' || !navigator.serviceWorker.controller) return;
          if (activationAttempt) postSkipWaiting(worker);
          else if (catchUpActiveWorker(registration, authorization, worker)) return;
          else if (TARGET_BUILD !== PAGE_BUILD) showUpdateNotice({ source:'update-installed', worker:worker, targetBuild:TARGET_BUILD });
        });
      }
      registration.addEventListener('updatefound', observeInstallingWorker);
      observeInstallingWorker();
      registration.update().catch(function () {});
      return registration;
    }).catch(function (error) {
      registrationPromise = null;
      document.documentElement.dataset.serviceWorkerPass = 'unavailable';
      throw error;
    });
    return registrationPromise;
  }

  function showUpdateNotice(detail, verifiedAuthorization) {
    var info = detail && typeof detail === 'object' ? detail : {};
    if (activationAttempt || reloadScheduled) return Promise.resolve(banner);
    if (info.worker) pendingWorker = info.worker;
    return (verifiedAuthorization ? Promise.resolve(verifiedAuthorization) : authorizeSystemUpdate(true)).then(function (authorization) {
      if (activationAttempt || reloadScheduled) return banner;
      if (authorization.transient) return null;
      if (activeBuildIsNewer(authorization.activeBuild)) {
        showReloadRequiredNotice({ source:'active-release-detected', activeBuild:authorization.activeBuild });
        return null;
      }
      if (authorization.activeBuild === PAGE_BUILD && !authorization.pendingBuild) {
        clearResolvedUpdateNotice();
        var ready = installedWorker(registrationRef);
        if (ready) catchUpActiveWorker(registrationRef, authorization, ready);
        return null;
      }
      if (!pendingReleaseNeedsActivation(authorization)) return null;
      if (SILENT_UPDATE_UI) {
        dispatchUpdateRequired(info);
        return null;
      }
      dispatchUpdateRequired(info);
      var pendingBuild = authorization.pendingBuild || normalizeBuild(info.targetBuild) || TARGET_BUILD;
      if (authorization.allowed && pendingBuild && isUpdateSnoozed(pendingBuild)) {
        document.documentElement.dataset.systemUpdateSnoozedBuild = pendingBuild;
        document.documentElement.dataset.systemUpdateSnoozePass = UPDATE_SESSION_SNOOZE_PASS;
        removeBanner();
        return null;
      }
      if (!authorization.allowed) {
        if (authorization.transient || authorization.reason === 'authorization_unavailable') {
          return createBanner(
            '새 버전이 감지됐지만 업데이트 권한을 확인하지 못했습니다. 네트워크 상태를 확인하십시오.',
            '권한 다시 확인',
            applyUpdate,
            true
          );
        }
        removeBanner();
        return null;
      }
      return createBanner(
        '새 버전이 준비되었습니다. 업데이트 적용을 누르면 활성화 후 자동으로 새 버전으로 전환됩니다.',
        '업데이트 적용',
        applyUpdate,
        true
      );
    });
  }

  globalThis.__TXT_READER_REQUIRE_UPDATE__ = function (detail) {
    return showUpdateNotice(detail || { source:'build-mismatch' });
  };
  window.addEventListener('txt-reader:build-update-required', function (event) {
    showUpdateNotice(event && event.detail || { source:'build-mismatch-event' });
  });
  navigator.serviceWorker.addEventListener('message', function (event) {
    if (!event || !event.data) return;
    var accepted = event.data.type === 'TXT_READER_CLIENT_BUILD_ACCEPTED';
    if (accepted) acceptEntryController(event);
    var candidate = accepted ? navigator.serviceWorker.controller
      : event.data.type === 'TXT_READER_LOCAL_PREPARATION_REVISION' ? passiveCatchUpWorker : null;
    if (IS_LIBRARY_PAGE && pageAssetRevision && candidate && event.source === candidate && event.data.build === PAGE_BUILD
      && event.data.revision === pageAssetRevision && preparationWorker !== candidate) {
      preparationWorker = candidate;
      firstPreparation?.controllerChanged();
    }
    if (event.data.type === 'TXT_READER_BUILD_MISMATCH') showUpdateNotice({ source:'service-worker-message', activeBuild:event.data.activeBuild, requestedBuild:event.data.requestedBuild });
    if (event.data.type === 'TXT_READER_RELOAD_REQUIRED') {
      if (activationAttempt || hasUpdateIntent()) scheduleReload();
      else checkActiveRelease(true);
    }
    if (event.data.type === 'TXT_READER_SYSTEM_UPDATE_DENIED') {
      if (passiveCatchUpWorker && event.source === passiveCatchUpWorker) {
        passiveCatchUpWorker = null;
        return;
      }
      var reason = String(event.data.reason || 'permission_required');
      clearUpdateIntent();
      clearAttempt();
      if (reason === 'authorization_unavailable') {
        authorizationCache = { allowed:false, transient:true, reason:reason, subAdminAllowed:false, libraryAccessAllowed:false, metadataAccessAllowed:false, activeBuild:PAGE_BUILD, pendingBuild:'', packageBuild:PACKAGE_BUILD, updateAvailable:false };
        authorizationAt = Date.now();
        if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '업데이트 권한 확인에 실패했습니다. 네트워크 상태를 확인하십시오.';
        setButtonReady('권한 다시 확인');
        return;
      }
      authorizationCache = { allowed:false, transient:false, reason:reason, subAdminAllowed:false, libraryAccessAllowed:false, metadataAccessAllowed:false, activeBuild:PAGE_BUILD, pendingBuild:'', packageBuild:PACKAGE_BUILD, updateAvailable:false };
      authorizationAt = Date.now();
      if (bannerMessageRef && bannerMessageRef.isConnected) bannerMessageRef.textContent = '이 계정에는 시스템 업데이트 권한이 없습니다.';
      setButtonReady('업데이트 적용');
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    pendingWorker = null;
    passiveCatchUpWorker = null;
    if (preparationWorker !== navigator.serviceWorker.controller) preparationWorker = null;
    entryReadyAccepted = false;
    entryRevisionMismatch = false;
    firstPreparation?.controllerChanged();
    if (activationAttempt || hasUpdateIntent()) {
      scheduleReload();
      return;
    }
    if (reloadRequired) { announceClientBuild('TXT_READER_RELOAD_DEFERRED'); return; }
    announceClientBuild();
  });

  var protocol = String(location.protocol || '').toLowerCase();
  var host = String(location.hostname || '').toLowerCase();
  if (protocol !== 'https:' && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') return;

  // Announce synchronously so a freshly reloaded page is removed from the
  // active worker's stale-client gate before transitive ESM imports begin.
  announceClientBuild();
  var activeReleaseTimer = 0, activeReleasePaused = false, lastReleaseCheck = 0;
  function activeReleaseCheckDelay() {
    // During uninterrupted reading, passive release checks are less frequent.
    // Worker mismatch messages, visibility return and online return still
    // check immediately. Library and login pages retain the 60-second policy.
    var reader = document.getElementById && document.getElementById('reader');
    return reader && reader.style && reader.style.display === 'block' ? 300000 : 60000;
  }
  function armActiveReleaseCheck() {
    window.clearTimeout(activeReleaseTimer); activeReleaseTimer = 0;
    if (IS_LOCAL_APP_PAGE || activeReleasePaused || document.visibilityState !== 'visible' || navigator.onLine === false) return;
    var delay = activeReleaseCheckDelay();
    var elapsed = lastReleaseCheck ? Math.max(0, Date.now() - lastReleaseCheck) : 0;
    activeReleaseTimer = window.setTimeout(checkActiveRelease, Math.max(0, delay - elapsed));
  }
  firstPreparation = createFirstPreparationIndicator();
  startRegistration().then(checkActiveRelease).catch(function () { firstPreparation?.registrationFailed(); });
  function createFirstPreparationIndicator() {
    if(!IS_LIBRARY_PAGE)return null;
    var readyKey='txt-reader.first-offline-preparation.v1';
    var readyValue=pageAssetRevision?PAGE_BUILD+':'+pageAssetRevision:'1';
    try { if(localStorage.getItem(readyKey)===readyValue)return null; } catch (_) {}
    // The shelf's language runtime translates these source strings, including
    // control labels, when the selected dictionary becomes available.
    var words = {
      title:'첫 접속 준비', registering:'브라우저에 오프라인 기능을 등록하는 중…',
      queued:'서재가 열리면 오프라인 파일을 준비합니다.', waiting:'오프라인 파일 저장을 시작할 준비가 됐습니다.',
      checking:'이미 저장된 파일을 확인하는 중…', library:'로컬 서재 파일을 준비하는 중…', reader:'로컬 리더 파일을 준비하는 중…',
      verifying:'오프라인 파일을 검증하는 중…', complete:'오프라인 서재와 리더 준비 완료',
      offline:'연결이 복구되면 오프라인 파일을 준비할 수 있습니다.', saveData:'데이터 절약 모드입니다. 필요할 때 준비를 시작하세요.',
      error:'오프라인 준비를 완료하지 못했습니다.', retry:'다시 시도', begin:'준비 시작',
      minimize:'준비 창 최소화', close:'준비 창 닫기', restore:'준비 창 펼치기',
      libraryProgress:'로컬 서재', readerProgress:'로컬 리더'
    };
    var viewKey='txt-reader.first-offline-preparation-view.v1', mode;
    try { mode=sessionStorage.getItem(viewKey); } catch (_) {}
    var panel, details, minimize, dock, dockLabel, dockValue, message, meter, meterLabel, count, countLabel, countValue, retry;
    var channel, channelWorker, timer, hideTimer, paused=false, completed=false, shelfBooted=false, started=false, suspended=false, manual=false;
    var pendingView;
    var labelSources=new WeakMap();
    function setLabel(node,source){
      if(labelSources.get(node)===source)return;
      labelSources.set(node,source);
      node.textContent=source;
    }
    function setMode(next){
      mode=next;
      try { sessionStorage.setItem(viewKey,next); } catch (_) {}
      if(next==='closed'){panel?.remove();return;}
      render();
      (next==='minimized'?dock:minimize).focus();
    }
    function control(label,symbol,action){
      var button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-label',label);
      button.title=label;
      button.textContent=symbol;
      button.addEventListener('click',action);
      return button;
    }
    function render(){
      if(!shelfBooted || !document.body || !pendingView || mode==='closed')return;
      if(!panel){
        panel=document.createElement('aside');
        panel.className='txt-reader-first-preparation';
        panel.setAttribute('aria-label',words.title);
        details=document.createElement('div');
        var header=document.createElement('div');header.className='txt-reader-first-preparation-header';
        var title=document.createElement('strong');title.textContent=words.title;
        minimize=control(words.minimize,'−',function(){setMode('minimized');});
        var close=control(words.close,'×',function(){setMode('closed');});
        header.append(title,minimize,close);
        dock=control(words.restore,'',function(){setMode('expanded');});
        dock.className='txt-reader-first-preparation-dock';
        dockLabel=document.createElement('span');dockLabel.id='txt-reader-first-preparation-dock-label';
        dockValue=document.createElement('span');dockValue.id='txt-reader-first-preparation-dock-value';
        dock.setAttribute('aria-describedby',dockLabel.id+' '+dockValue.id);
        dock.append(dockLabel,dockValue);
        message=document.createElement('div');message.setAttribute('role','status');
        meter=document.createElement('progress');
        count=document.createElement('span');count.className='txt-reader-first-preparation-count';
        countLabel=document.createElement('span');
        countValue=document.createElement('span');
        count.append(countLabel,countValue);
        retry=document.createElement('button');retry.type='button';
        retry.addEventListener('click',retryPreparation);
        details.append(header,message,meter,count,retry);
        panel.append(details,dock);
        document.body.append(panel);
      }
      var view=pendingView;
      panel.dataset.stage=view.stage;
      var minimized=mode==='minimized';
      panel.classList.toggle('is-minimized',minimized);
      details.hidden=minimized;dock.hidden=!minimized;
      var hasCount=view.total>0, done=Math.max(0,Math.min(view.done,view.total));
      var percentage=hasCount?Math.floor(100*done/view.total):null;
      var stageLabel=hasCount?words[view.stage+'Progress']:words[view.stage];
      if(minimized){
        setLabel(dockLabel,stageLabel);
        setLabel(dockValue,hasCount?' '+percentage+'%':view.stage==='complete'?' · 100%':'');
        return;
      }
      setLabel(message,words[view.stage]);
      meter.hidden=!hasCount;count.hidden=!hasCount&&view.stage!=='complete';
      if(hasCount){
        if(meterLabel!==stageLabel){meterLabel=stageLabel;meter.setAttribute('aria-label',stageLabel);}
        meter.max=view.total;meter.value=done;
        setLabel(countLabel,stageLabel);
        setLabel(countValue,' '+percentage+'% ('+done+' / '+view.total+')');
      }else if(view.stage==='complete'){
        setLabel(countLabel,'');
        setLabel(countValue,'100%');
      }
      retry.hidden=!view.canRetry;
      setLabel(retry,view.stage==='saveData'?words.begin:words.retry);
      retry.disabled=navigator.onLine===false;
    }
    function show(stage,done,total,canRetry){
      pendingView={stage,done:done||0,total:total||0,canRetry};
      render();
    }
    function stopListening(){
      window.clearTimeout(timer);
      if(channel){
        try{channel.port1.postMessage({type:'stop'});}catch(_){}
        channel.port1.close();
        channel=null;
        channelWorker=null;
      }
    }
    function armTimeout(){
      window.clearTimeout(timer);
      timer=window.setTimeout(function(){
        stopListening();
        show(navigator.onLine===false?'offline':'error',0,0,true);
      },channel ? 200000 : ENTRY_WORKER_DOWNLOAD_TIMEOUT_MS + 10000);
    }
    function controllerChanged(){
      if(completed||paused)return;
      if(channel && channelWorker===offlinePreparationWorker())return;
      stopListening();
      if(navigator.onLine===false){show('offline',0,0,true);return;}
      if(!offlinePreparationWorker()){show('registering');armTimeout();return;}
      if(started){start();return;}
      if(shelfBooted&&navigator.connection?.saveData)show('saveData',0,0,true);
      else show(shelfBooted?'waiting':'queued');
    }
    function start(){
      if(completed||paused||channel)return;
      started=true;
      if(!manual&&document.visibilityState==='hidden'){suspended=true;return;}
      suspended=false;
      var worker=offlinePreparationWorker();
      if(navigator.onLine===false || !worker){controllerChanged();return;}
      show('checking');
      var request=new MessageChannel();channel=request;
      channelWorker=worker;
      request.port1.onmessage=function(event){
        if(channel!==request)return;
        var data=event.data || {};
        if(data.type==='progress'){
          if(!['checking','library','reader','verifying'].includes(data.stage))return;
          armTimeout();
          show(data.stage,data.completed,data.total);
        }else if(data.type==='result'){
          stopListening();
          if(data.paused){suspended=true;show('waiting');if(document.visibilityState!=='hidden')start();return;}
          if(!data.ready || (pageAssetRevision && data.revision!==pageAssetRevision)){show('error',0,0,true);return;}
          completed=true;
          try{localStorage.setItem(readyKey,readyValue);}catch(_){}
          show('complete');
          hideTimer=window.setTimeout(function(){panel?.remove();},6000);
        }
      };
      armTimeout();
      try{channelWorker.postMessage({
        type:'TXT_READER_CLIENT_BOOT_COMPLETE',build:PAGE_BUILD,revision:pageAssetRevision,manual:manual,pass:PASS
      },[request.port2]);}catch(_){request.port2.close();stopListening();show('error',0,0,true);}
    }
    function registrationFailed(){
      if(completed||paused||offlinePreparationWorker())return;
      stopListening();
      show(navigator.onLine===false?'offline':'error',0,0,true);
    }
    function retryPreparation(){
      if(navigator.onLine===false)return;
      manual=true;
      if(offlinePreparationWorker()){
        if(shelfBooted)start();
        else controllerChanged();
        return;
      }
      controllerChanged();
      startRegistration().then(async function(registration){
        var authorization = await authorizeSystemUpdate(true);
        if (!catchUpActiveWorker(registration, authorization, registration.waiting)) await registration.update();
      }).catch(registrationFailed);
    }
    document.addEventListener('visibilitychange',function(){if(suspended&&document.visibilityState!=='hidden')start();});
    window.addEventListener('online',controllerChanged);
    window.addEventListener('storage',function(event){
      if(event.key!==readyKey || event.newValue!==readyValue || channel || completed)return;
      completed=true;
      stopListening();
      pendingView=null;
      panel?.remove();
    });
    window.addEventListener('offline',function(){if(!completed){stopListening();controllerChanged();}});
    window.addEventListener('pagehide',function(){paused=true;stopListening();window.clearTimeout(hideTimer);});
    window.addEventListener('pageshow',function(){ if(!paused)return;
      paused=false;
      if(completed){panel?.remove();return;}
      controllerChanged();
    });
    controllerChanged();
    return {start,controllerChanged,registrationFailed,shelfReady:function(){shelfBooted=true;controllerChanged();}};
  }
  // A tab can miss worker messages while sleeping. Check the active release
  // when it becomes visible and periodically while it remains open.
  function checkActiveRelease(fromWorkerMessage) {
    if (IS_LOCAL_APP_PAGE || activeReleasePaused || navigator.onLine === false || reloadScheduled || activationAttempt || (document.visibilityState !== 'visible' && fromWorkerMessage !== true)) return;
    if (lastReleaseCheck && Date.now() - lastReleaseCheck < 15000) { armActiveReleaseCheck(); return; }
    lastReleaseCheck = Date.now();
    window.clearTimeout(activeReleaseTimer);
    authorizeSystemUpdate(true).then(function (fresh) {
      if (reloadScheduled || activationAttempt || fresh.transient) return;
      if (activeBuildIsNewer(fresh.activeBuild)) {
        showReloadRequiredNotice({ source:'visibility-active-release-check', activeBuild:fresh.activeBuild });
      } else if (fresh.activeBuild === PAGE_BUILD && !pendingReleaseNeedsActivation(fresh)) {
        clearResolvedUpdateNotice(false);
        var waiting = installedWorker(registrationRef);
        if (waiting) catchUpActiveWorker(registrationRef, fresh, waiting);
      } else if (fresh.activeBuild === PAGE_BUILD && pendingReleaseNeedsActivation(fresh)) {
        showUpdateNotice({ source:'visibility-pending-release-check', targetBuild:fresh.pendingBuild }, fresh);
      }
    }).finally(armActiveReleaseCheck);
  }
  document.addEventListener('visibilitychange', function () { window.clearTimeout(activeReleaseTimer); checkActiveRelease(); });
  window.addEventListener('txt-reader:reader-view-change', armActiveReleaseCheck);
  window.addEventListener('offline', function () { window.clearTimeout(activeReleaseTimer); });
  window.addEventListener('online', checkActiveRelease);
  window.addEventListener('pagehide', function () { activeReleasePaused = true; window.clearTimeout(activeReleaseTimer); });
  window.addEventListener('pageshow', function () { activeReleasePaused = false; checkActiveRelease(); });
  checkActiveRelease();
})();
